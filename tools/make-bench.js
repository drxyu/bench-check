// tools/make-bench.js
// Gets the bench photo ready for the bench tool (stage/bench-tool.html), as bench/source.jpg: outside the
// served folders, since a phone photo can carry its location; the tool saves a clean copy for the stage.
//   npm run bench -- <photo>          converts a photo from the phone (HEIC, JPEG, PNG) with macOS sips
//   npm run bench -- --placeholder    draws a stand-in bench: every demo container in a rack, each with
//                                     its flag label (real QR code, sample ID, handwriting), in bench order
// Then open http://localhost:8787/stage/bench-tool.html, read the codes, check the boxes and save.

import bwipjs from 'bwip-js';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TUBES, findSample } from '../core/scenario.js';
import { parseCode } from '../core/codes.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(root, 'bench', 'source.jpg');
const MAX_SIDE = 2400;
export const PLACEHOLDER_ORDER = TUBES.map((t) => t.tag);
const CAP = '#2f7de1';
const slotX = (i) => 960 + (i - (PLACEHOLDER_ORDER.length - 1) / 2) * 230;
const log = (text) => console.log(`[bench] ${text}`);
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  if (r.error) throw new Error(`${cmd} failed to start: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed: ${(r.stderr || r.stdout).trim()}`);
  return r.stdout;
}

function qr(text, x, y, size) {
  const svg = bwipjs.toSVG({ bcid: 'qrcode', text, eclevel: 'M', paddingwidth: 2, paddingheight: 2, backgroundcolor: 'FFFFFF' });
  const viewBox = /viewBox="([^"]+)"/.exec(svg)[1];
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="${viewBox}" shape-rendering="crispEdges">${inner}</svg>`;
}

function tube(t, cx) {
  const { sampleId } = parseCode(t.code);
  const sample = findSample(sampleId);
  const cardW = 196;
  const cardX = cx - cardW / 2;
  const cardY = 372;
  return `<g>
    <rect x="${cx - 34}" y="330" width="68" height="420" rx="10" fill="url(#body)" stroke="rgba(255,255,255,0.55)" stroke-width="2"/>
    <rect x="${cx - 30}" y="560" width="60" height="186" rx="8" fill="url(#liquid)"/>
    <rect x="${cx - 22}" y="338" width="8" height="400" rx="4" fill="rgba(255,255,255,0.35)"/>
    <rect x="${cx - 42}" y="284" width="84" height="54" rx="8" fill="${CAP}"/>
    <rect x="${cx - 42}" y="284" width="84" height="14" rx="7" fill="rgba(255,255,255,0.25)"/>
    ${[0, 1, 2, 3, 4, 5].map((k) => `<rect x="${cx - 38 + k * 14}" y="300" width="4" height="36" fill="rgba(0,0,0,0.18)"/>`).join('')}
    <g transform="rotate(${((t.tag.charCodeAt(1) * 7) % 5) - 2} ${cx} ${cardY + 90})">
      <rect x="${cardX + 4}" y="${cardY + 6}" width="${cardW}" height="186" rx="6" fill="rgba(0,0,0,0.35)"/>
      <rect x="${cardX}" y="${cardY}" width="${cardW}" height="186" rx="6" fill="#f6f3ea" stroke="#d2cbb8" stroke-width="1.5"/>
      ${qr(t.code, cardX + 8, cardY + 8, 112)}
      <text x="${cardX + 126}" y="${cardY + 46}" font-family="Menlo, monospace" font-size="21" font-weight="700" fill="#111">${esc(sampleId)}</text>
      <text x="${cardX + 126}" y="${cardY + 72}" font-family="Menlo, monospace" font-size="15" fill="#555">${esc(t.tag)}</text>
      <text x="${cardX + 126}" y="${cardY + 94}" font-family="Menlo, monospace" font-size="13" fill="#777">${sample ? `RUN ${esc(sample.run)}` : ''}</text>
      <line x1="${cardX + 10}" y1="${cardY + 138}" x2="${cardX + cardW - 10}" y2="${cardY + 138}" stroke="#d8d1bd" stroke-width="1.5"/>
      <text x="${cardX + 20}" y="${cardY + 172}" font-family="Bradley Hand, Noteworthy, cursive" font-size="30" fill="#1d3a8a" transform="rotate(-3 ${cardX + 20} ${cardY + 172})">${esc(t.handwriting ?? '')}</text>
    </g>
  </g>`;
}

export function placeholderSvg() {
  const tubes = PLACEHOLDER_ORDER.map((tag, i) => tube(TUBES.find((t) => t.tag === tag), slotX(i))).join('\n');
  const holes = PLACEHOLDER_ORDER.map((_, i) => `<ellipse cx="${slotX(i)}" cy="676" rx="48" ry="12" fill="#5a6b7c"/>`).join('');
  const wells = [];
  for (let r = 0; r < 3; r += 1) for (let c = 0; c < 9; c += 1) wells.push(`<circle cx="${190 + c * 44}" cy="${930 + r * 42}" r="15" fill="#d9dee3" stroke="#aab3bc" stroke-width="2"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">
  <defs>
    <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b3540"/><stop offset="1" stop-color="#1b232b"/></linearGradient>
    <linearGradient id="top" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a434c"/><stop offset="1" stop-color="#191e23"/></linearGradient>
    <linearGradient id="body" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="rgba(220,235,245,0.30)"/><stop offset="0.5" stop-color="rgba(255,255,255,0.12)"/><stop offset="1" stop-color="rgba(200,215,230,0.34)"/></linearGradient>
    <linearGradient id="liquid" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="rgba(255,214,170,0.55)"/><stop offset="1" stop-color="rgba(238,170,120,0.75)"/></linearGradient>
    <linearGradient id="rack" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfe3f4"/><stop offset="1" stop-color="#8fb0cc"/></linearGradient>
    <radialGradient id="light" cx="0.5" cy="0.35" r="0.75"><stop offset="0" stop-color="rgba(255,250,235,0.20)"/><stop offset="1" stop-color="rgba(0,0,0,0.45)"/></radialGradient>
  </defs>
  <rect width="1920" height="460" fill="url(#wall)"/>
  ${Array.from({ length: 9 }, (_, i) => `<line x1="${i * 240}" y1="0" x2="${i * 240}" y2="460" stroke="rgba(255,255,255,0.05)" stroke-width="3"/>`).join('')}
  <rect y="440" width="1920" height="640" fill="url(#top)"/>
  <rect y="436" width="1920" height="10" fill="#4a545e"/>
  <ellipse cx="960" cy="812" rx="860" ry="40" fill="rgba(0,0,0,0.45)"/>
  ${tubes}
  <rect x="150" y="640" width="1620" height="44" rx="10" fill="#e2eef8"/>
  ${holes}
  <rect x="150" y="676" width="1620" height="130" rx="12" fill="url(#rack)"/>
  ${PLACEHOLDER_ORDER.map((_, i) => `<circle cx="${slotX(i)}" cy="742" r="20" fill="#7c9bb6"/>`).join('')}
  <text x="1740" y="790" text-anchor="end" font-family="Helvetica, Arial, sans-serif" font-size="20" font-weight="700" fill="#5e7d98">BENCH 3 · RACK B</text>
  <g transform="rotate(-4 380 970)">
    <rect x="150" y="890" width="460" height="190" rx="14" fill="#eef1f4" stroke="#b9c2cb" stroke-width="3"/>
    ${wells.join('')}
  </g>
  <g transform="rotate(-18 1560 960)">
    <rect x="1300" y="944" width="420" height="34" rx="16" fill="#e8ecef" stroke="#a9b3bc" stroke-width="2"/>
    <rect x="1700" y="950" width="120" height="22" rx="8" fill="#2f7de1"/>
    <path d="M1300 952 L1210 961 L1300 970 Z" fill="#dfe6ea" stroke="#a9b3bc" stroke-width="2"/>
  </g>
  <rect width="1920" height="1080" fill="url(#light)"/>
</svg>`;
}

function makePlaceholder() {
  const dir = mkdtempSync(join(tmpdir(), 'bench-'));
  try {
    const svg = join(dir, 'bench.svg');
    const png = join(dir, 'bench.png');
    writeFileSync(svg, placeholderSvg());
    run('rsvg-convert', ['-w', '1920', '-h', '1080', svg, '-o', png]);
    run('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '88', png, '--out', OUT]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  log(`placeholder bench drawn: ${PLACEHOLDER_ORDER.join(' ')} -> bench/source.jpg`);
}

function convertPhoto(file) {
  const input = resolve(file);
  if (!existsSync(input)) throw new Error(`no such photo: ${input}`);
  const props = run('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', input]);
  const w = Number(/pixelWidth: (\d+)/.exec(props)?.[1]);
  const h = Number(/pixelHeight: (\d+)/.exec(props)?.[1]);
  if (!w || !h) throw new Error(`sips could not read the size of ${input}`);
  const args = ['-s', 'format', 'jpeg', '-s', 'formatOptions', '90'];
  if (Math.max(w, h) > MAX_SIDE) args.push('-Z', String(MAX_SIDE));
  run('sips', [...args, input, '--out', OUT]);
  log(`photo ${w}x${h} -> bench/source.jpg${Math.max(w, h) > MAX_SIDE ? ` (longest side ${MAX_SIDE})` : ''}`);
}

function main() {
  const arg = process.argv[2];
  if (!arg) {
    console.error('usage: npm run bench -- <photo> | --placeholder');
    process.exit(2);
  }
  mkdirSync(dirname(OUT), { recursive: true });
  if (arg === '--placeholder') makePlaceholder();
  else convertPhoto(arg);
  log('next: npm run stage, then open http://localhost:8787/stage/bench-tool.html to read the codes and save');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    main();
  } catch (err) {
    console.error(`[bench] ${err.message}`);
    process.exit(1);
  }
}
