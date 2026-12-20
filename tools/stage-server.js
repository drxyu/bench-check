// tools/stage-server.js
// Local demo server: serves the stage (/stage/) and the printables (/print/), and relays between the glasses
// and the stage. The glasses POST snapshots to /link/state and read operator commands from /link/commands
// (SSE) or /link/poll; the stage reads snapshots from /link/stream (SSE) and POSTs commands to /link/command.
// Command ids rise across restarts and the glasses only get commands from the last few seconds, so a restart
// or a reconnect never replays old commands.
// The bench tool reads the raw bench photo (bench/source.jpg, outside the served folders) through
// /bench/source.jpg and saves the prepared scan through /bench/save, both from this laptop only.
// Usage: node tools/stage-server.js [--port 8787]

import { createServer } from 'node:http';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { benchScanSource, isLoopback, parseBenchSave, MAX_PHOTO_BYTES } from './bench-file.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const MOUNTS = { '/stage/': join(root, 'stage'), '/print/': join(root, 'print') };
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.json': 'application/json; charset=utf-8',
};
const MAX_BODY = 512 * 1024;
const KEEP_COMMANDS = 100;
const PING_MS = 15000;
const PRESENCE_MS = 2000;
const SEEN_FRESH_MS = 6000;
export const COMMAND_TTL_MS = 5000;

const consoleLog = (tag, text) => console.log(`[stage-server] ${new Date().toISOString().slice(11, 19)} ${tag}: ${text}`);

/** Clock-based so a restarted relay keeps numbering above ids the glasses already saw. */
export function nextCommandId(prevId, now) {
  return Math.max(prevId + 1, now);
}

export function freshCommands(commands, after, now, ttl = COMMAND_TTL_MS) {
  return commands.filter((m) => m.id > after && now - m.at <= ttl);
}

export function lanUrls(port) {
  const out = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(`http://${a.address}:${port}`);
  }
  const linkLocal = (u) => (u.includes('//169.254.') ? 1 : 0);
  return out.sort((a, b) => linkLocal(a) - linkLocal(b));
}

const LOCAL_NAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Only the bench tool page this server serves, opened on this laptop: other pages and other hosts are refused. */
export function benchRefusal(req, port, { json = false } = {}) {
  if (!isLoopback(req.socket?.remoteAddress)) return `from ${req.socket?.remoteAddress}`;
  const local = (url) => {
    try {
      const u = new URL(url);
      return LOCAL_NAMES.has(u.hostname) && Number(u.port || 80) === port;
    } catch {
      return false;
    }
  };
  if (!local(`http://${req.headers.host ?? ''}`)) return `host ${req.headers.host}`;
  if (req.headers.origin !== undefined && !local(req.headers.origin)) return `origin ${req.headers.origin}`;
  if (json && !String(req.headers['content-type'] ?? '').startsWith('application/json')) return 'not JSON';
  return null;
}

/** The served file for a URL path: null outside the mounts, false when it escapes its folder. */
export function staticFile(path) {
  const mount = Object.keys(MOUNTS).find((m) => path.startsWith(m));
  if (!mount) return null;
  const base = MOUNTS[mount];
  let rel = decodeURIComponent(path.slice(mount.length)) || 'index.html';
  if (rel.endsWith('/')) rel += 'index.html';
  const file = normalize(join(base, rel));
  return file === base || file.startsWith(base + sep) ? file : false;
}

const BENCH_FILES = { scan: join(root, 'core', 'bench-scan.js'), photos: join(root, 'stage'), source: join(root, 'bench', 'source.jpg') };

function syncCore() {
  const r = spawnSync(process.execPath, [join(root, 'tools', 'sync-core.js')], { encoding: 'utf8' });
  return r.status === 0 ? null : (r.stderr || r.stdout || `exit ${r.status}`).trim().split('\n').at(-1);
}

/** Starts one stage server with its own relay state; resolves with the listening server. */
export function startServer({ port = 8787, log = consoleLog, now = Date.now, benchFiles = BENCH_FILES, sync = syncCore } = {}) {
  const relay = {
    snapshot: null,
    snapshotAt: 0,
    glassesSeenAt: 0,
    commands: [],
    lastId: 0,
    streams: new Set(),
    commandStreams: new Set(),
  };

  function sse(res) {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'access-control-allow-origin': '*',
    });
    res.write('retry: 1500\n\n');
  }

  function send(res, data) {
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  }

  /** The glasses count as present while their command stream is open or they posted or polled recently. */
  function presence() {
    const fresh = relay.glassesSeenAt > 0 && Date.now() - relay.glassesSeenAt < SEEN_FRESH_MS;
    return { glasses: relay.commandStreams.size > 0 || fresh, lastSeenMs: relay.glassesSeenAt ? Date.now() - relay.glassesSeenAt : null };
  }

  function broadcastPresence() {
    const p = presence();
    for (const s of relay.streams) send(s, { presence: p });
  }

  function json(res, status, data) {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
    res.end(JSON.stringify(data));
  }

  function readBody(req, limit = MAX_BODY) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > limit) {
          reject(new Error('body too large'));
          req.destroy();
          return;
        }
        chunks.push(c);
      });
      req.on('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
        } catch {
          reject(new Error('body is not JSON'));
        }
      });
      req.on('error', reject);
    });
  }

  async function handleLink(req, res, path, query) {
    if (path === '/link/state' && req.method === 'POST') {
      const body = await readBody(req);
      if (!body || typeof body.snapshot !== 'object' || !body.snapshot || !body.snapshot.state) return json(res, 400, { error: 'snapshot missing' });
      const first = !relay.snapshot;
      relay.snapshot = body.snapshot;
      relay.snapshotAt = Date.now();
      relay.glassesSeenAt = relay.snapshotAt;
      if (first) log('link', 'first snapshot from the glasses');
      for (const s of relay.streams) send(s, { snapshot: relay.snapshot, at: relay.snapshotAt });
      return json(res, 200, { ok: true, stages: relay.streams.size });
    }
    if (path === '/link/stream' && req.method === 'GET') {
      sse(res);
      relay.streams.add(res);
      log('link', `stage connected (${relay.streams.size})`);
      send(res, { presence: presence() });
      if (relay.snapshot) send(res, { snapshot: relay.snapshot, at: relay.snapshotAt });
      req.on('close', () => {
        relay.streams.delete(res);
        log('link', `stage left (${relay.streams.size})`);
      });
      return null;
    }
    if (path === '/link/command' && req.method === 'POST') {
      const body = await readBody(req);
      const command = body && body.command;
      if (!command || typeof command.type !== 'string') return json(res, 400, { error: 'command.type missing' });
      relay.lastId = nextCommandId(relay.lastId, now());
      const msg = { id: relay.lastId, at: now(), command };
      relay.commands.push(msg);
      if (relay.commands.length > KEEP_COMMANDS) relay.commands.shift();
      for (const s of relay.commandStreams) send(s, msg);
      log('command', `#${msg.id} ${JSON.stringify(command)} -> ${relay.commandStreams.size} stream(s)`);
      return json(res, 200, { ok: true, id: msg.id, listeners: relay.commandStreams.size });
    }
    if (path === '/link/commands' && req.method === 'GET') {
      sse(res);
      relay.commandStreams.add(res);
      relay.glassesSeenAt = Date.now();
      log('link', `glasses command stream open (${relay.commandStreams.size})`);
      broadcastPresence();
      req.on('close', () => {
        relay.commandStreams.delete(res);
        relay.glassesSeenAt = Date.now();
        log('link', `glasses command stream closed (${relay.commandStreams.size})`);
        broadcastPresence();
      });
      return null;
    }
    if (path === '/link/poll' && req.method === 'GET') {
      relay.glassesSeenAt = Date.now();
      const after = Number(query.get('after')) || 0;
      return json(res, 200, freshCommands(relay.commands, after, now()));
    }
    if (path === '/link/status' && req.method === 'GET') {
      return json(res, 200, {
        ...presence(),
        stages: relay.streams.size,
        commandStreams: relay.commandStreams.size,
        commands: relay.commands.length,
        lan: lanUrls(server.address().port),
      });
    }
    return json(res, 404, { error: 'unknown link endpoint' });
  }

  /** Writes the photo first: a scan file never names a photo that is not there. */
  /** The raw phone photo can carry its location, so it lives outside the served folders and only this laptop reads it. */
  async function handleBenchSource(req, res) {
    const why = benchRefusal(req, server.address().port);
    if (why) {
      log('bench', `raw photo refused: ${why}`);
      return json(res, 404, { error: 'not found' });
    }
    try {
      const body = await readFile(benchFiles.source);
      res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store' });
      return res.end(body);
    } catch {
      return json(res, 404, { error: 'no bench photo: run npm run bench first' });
    }
  }

  async function handleBenchSave(req, res) {
    const why = benchRefusal(req, server.address().port, { json: true });
    if (why) {
      log('bench', `save refused: ${why}`);
      return json(res, 403, { error: 'the bench tool saves from this laptop only' });
    }
    const body = await readBody(req, Math.ceil(MAX_PHOTO_BYTES * 1.4) + 64 * 1024);
    let parsed;
    try {
      parsed = parseBenchSave(body, now());
    } catch (err) {
      log('bench', `save refused: ${err.message}`);
      return json(res, 400, { error: err.message });
    }
    const { scan, jpeg } = parsed;
    const photoFile = join(benchFiles.photos, scan.photo);
    await mkdir(dirname(photoFile), { recursive: true });
    await writeFile(photoFile, jpeg);
    await writeFile(benchFiles.scan, benchScanSource(scan));
    const syncError = sync();
    log('bench', `saved ${scan.id}: ${scan.tubes.length} tubes, photo ${scan.photo} ${scan.size.join('x')} ${jpeg.length} bytes${syncError ? `; sync failed: ${syncError}` : '; core synced'}`);
    return json(res, 200, { ok: true, id: scan.id, tubes: scan.tubes.length, synced: !syncError, syncError });
  }

  async function handleStatic(req, res, path) {
    const file = staticFile(path);
    if (file === null) return false;
    if (file === false) {
      json(res, 403, { error: 'outside the served folder' });
      return true;
    }
    try {
      const info = await stat(file);
      if (!info.isFile()) throw new Error('not a file');
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(body);
    } catch {
      json(res, 404, { error: `not found: ${path}` });
    }
    return true;
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://local');
    const path = url.pathname;
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' });
        return res.end();
      }
      if (path === '/' || path === '/stage') {
        res.writeHead(302, { location: '/stage/' });
        return res.end();
      }
      if (path.startsWith('/link/')) return await handleLink(req, res, path, url.searchParams);
      if (path === '/bench/save' && req.method === 'POST') return await handleBenchSave(req, res);
      if (path === '/bench/source.jpg' && req.method === 'GET') return await handleBenchSource(req, res);
      if (await handleStatic(req, res, path)) return null;
      return json(res, 404, { error: 'not found' });
    } catch (err) {
      log('error', `${req.method} ${path}: ${err.message}`);
      if (!res.headersSent) json(res, 400, { error: err.message });
      else res.end();
      return null;
    }
  });

  const ping = setInterval(() => {
    for (const st of [...relay.streams, ...relay.commandStreams]) st.write(': ping\n\n');
  }, PING_MS);
  const presenceTimer = setInterval(broadcastPresence, PRESENCE_MS);
  ping.unref();
  presenceTimer.unref();
  server.on('close', () => {
    clearInterval(ping);
    clearInterval(presenceTimer);
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '0.0.0.0', () => {
      const actual = server.address().port;
      log('ready', `stage http://localhost:${actual}/stage/`);
      for (const url of lanUrls(actual)) log('lan', `${url}/stage/  (glasses link URL: ${url})`);
      resolve(server);
    });
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const argPort = process.argv.indexOf('--port');
  const port = Number(argPort > -1 ? process.argv[argPort + 1] : process.env.PORT) || 8787;
  startServer({ port }).catch((err) => {
    consoleLog('error', err.message);
    process.exit(1);
  });
}
