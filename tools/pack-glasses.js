// tools/pack-glasses.js
// Builds the glasses package: syncs core, copies glasses/ to dist/build/, stamps the build values into
// lib/config.js (build id, optional laptop link URL, this laptop's time zone offset), runs Rokid's checker
// and packs dist/bench-check.aix to check the size. AIUI Studio imports the dist/build/glasses folder.
// Usage: node tools/pack-glasses.js [--link http://<laptop-ip>:8787] [--build <id>] [--optimize]

import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const MAX_BYTES = 2 * 1024 * 1024;
const log = (text) => console.log(`[pack] ${text}`);

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : null;
}

export function normalizeLinkUrl(raw) {
  if (!raw) return '';
  const url = new URL(raw);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error(`link URL must be http or https: ${raw}`);
  if (url.pathname !== '/' || url.search || url.hash) throw new Error(`link URL must be the server root, like http://192.168.1.20:8787: ${raw}`);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || /^127\./.test(host) || host === '::1' || host === '0.0.0.0') {
    throw new Error(`the glasses cannot reach ${url.hostname}: use this laptop's Wi-Fi address, like http://192.168.1.20:8787`);
  }
  return url.origin;
}

/** A numeric link host that is none of this laptop's addresses usually means the laptop changed networks. */
export function linkHostWarning(linkUrl, addresses) {
  if (!linkUrl) return null;
  const host = new URL(linkUrl).hostname;
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || addresses.includes(host)) return null;
  return `link host ${host} is not an address of this laptop (${addresses.join(', ') || 'none'}): the glasses will not reach the stage`;
}

function localAddresses() {
  return Object.values(networkInterfaces())
    .flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal)
    .map((a) => a.address);
}

export function configSource({ build, linkUrl, tzOffsetMin }) {
  return `// glasses/lib/config.js (stamped by tools/pack-glasses.js)
// Build-time values for this package.

export const BUILD = ${JSON.stringify(build)};
export const LINK_URL = ${JSON.stringify(linkUrl)};
export const TZ_OFFSET_MIN = ${JSON.stringify(tzOffsetMin)};
`;
}

function stampNow() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function main() {
  const build = arg('--build') || stampNow();
  const linkUrl = normalizeLinkUrl(arg('--link'));
  const warning = linkHostWarning(linkUrl, localAddresses());
  if (warning) log(`WARNING ${warning}`);
  const tzOffsetMin = new Date().getTimezoneOffset();
  const out = join(root, 'dist', 'bench-check.aix');
  const work = join(root, 'dist', 'build', 'glasses');

  execFileSync(process.execPath, [join(root, 'tools', 'sync-core.js')], { stdio: 'inherit' });
  rmSync(join(root, 'dist', 'build'), { recursive: true, force: true });
  mkdirSync(dirname(work), { recursive: true });
  cpSync(join(root, 'glasses'), work, { recursive: true });
  writeFileSync(join(work, 'lib', 'config.js'), configSource({ build, linkUrl, tzOffsetMin }));
  log(`build ${build}, link ${linkUrl || '(none: stage runs on its own)'}, zone offset ${tzOffsetMin} min`);

  execFileSync('npx', ['aix', 'check', work], { stdio: 'inherit', cwd: root });
  const packArgs = ['aix', 'pack', work, '-o', out];
  if (process.argv.includes('--optimize')) packArgs.push('-O');
  execFileSync('npx', packArgs, { stdio: 'inherit', cwd: root });

  const bytes = statSync(out).size;
  log(`${out.replace(root + '/', '')}: ${(bytes / 1024).toFixed(1)} KiB`);
  if (bytes > MAX_BYTES) {
    log(`too large for the glasses (limit ${MAX_BYTES / 1024 / 1024} MiB)`);
    process.exit(1);
  }
  log(`next: AIUI Studio > import the folder ${work.replace(root + '/', '')} > Build & Review > Save as Draft; then on normal Wi-Fi: Hi Rokid > Settings > Developer Options > AIUI > Update glasses resource`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
