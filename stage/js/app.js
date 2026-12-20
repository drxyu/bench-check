// stage/js/app.js
// Capture view entry: scales the 1920x1080 canvas (the lens with its readouts) to the window, picks the snapshot
// source (simulation or the live glasses), plays each outcome's sound and voice line, and maps operator keys.
// Space steps the demo run on the simulation; the next step and the sound state are in the tab title.
// The simulation speaks; following the glasses is silent so the laptop doesn't echo them (V overrides until the next switch).
// URL options: the page follows the glasses unless ?mode=sim (the simulation), ?seed=1 (seeded 10:40 clock),
// ?report=<url of report.html> (base for the run-record QR when phones cannot reach this host).

import { lensModel } from '../core/lens-model.js';
import { clock } from '../core/present.js';
import { DEMO_BEATS, PLAYBOOK, seedTime } from '../core/script.js';
import { TUBES } from '../core/scenario.js';
import { createMirror } from './mirror.js';
import { createAudio } from './audio.js';
import { createSim, createFollow } from './sources.js';
import { createAutopilot, working } from './autopilot.js';
import { createOverlays } from './overlays.js';
import { createHud } from './hud.js';
import { createStepper, sendStep, stepText } from './stepper.js';

const AI_SOUND_DELAY_MS = 260;

const params = new URLSearchParams(location.search);
const recent = [];
function log(tag, ...parts) {
  const text = parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ');
  console.log(`[stage] ${tag}: ${text}`);
  recent.push(`${clock(Date.now())} ${tag}: ${text}`);
  if (recent.length > 6) recent.shift();
}

const $ = (id) => document.getElementById(id);
const stageEl = $('stage');
function fit() {
  const scale = Math.min(innerWidth / 1920, innerHeight / 1080);
  stageEl.style.transform = `scale(${scale})`;
  stageEl.style.left = `${(innerWidth - 1920 * scale) / 2}px`;
  stageEl.style.top = `${(innerHeight - 1080 * scale) / 2}px`;
}
addEventListener('resize', fit);
fit();

const seed = { on: params.get('seed') === '1', offset: 0 };
const now = () => Date.now() + (seed.on ? seed.offset : 0);
function seedTo(hhmmss) {
  if (seed.on) seed.offset = seedTime(hhmmss) - Date.now();
}
if (seed.on) seedTo('10:40:00');

const mirror = createMirror($('mirror'), { log });
const audio = createAudio({ log });
const overlays = createOverlays({ log });
const hud = createHud($('hud'), { log });
const feed = { frames: 0, lastAt: null };

const ui = { operator: false, link: 'off' };
let source = null;
let last = null;

const LINK_TEXT = { down: 'LINK DOWN', live: 'LIVE FROM GLASSES' };

function modeText() {
  if (autopilot.running) return `AUTOPILOT${source?.kind === 'follow' ? ' · GLASSES' : ''}`;
  return source?.kind === 'follow' ? LINK_TEXT[ui.link] ?? 'WAITING FOR GLASSES' : 'SIMULATION';
}

function hudContext() {
  return { now: now(), wall: Date.now(), mode: modeText(), link: source?.kind === 'follow' ? ui.link : 'sim', frames: feed.frames, lastFrameAt: feed.lastAt };
}

function modePill() {
  const sound = !audio.enabled ? 'SOUND OFF (V)' : audio.unlocked ? 'SOUND ON' : 'PRESS A KEY FOR SOUND';
  const step = stepper.finished ? 'RUN DONE, R RESETS' : `SPACE ${stepper.position + 1}/${RUN_STEPS.length}: ${stepText(RUN_STEPS[stepper.position])}`;
  document.title = `${modeText()} · ${step} · ${sound} · Bench Check`;
  hud.tick(hudContext());
}

function operatorLines() {
  return {
    autopilot: autopilot.running,
    seeded: seed.on,
    sound: audio.enabled,
    follow: source?.kind === 'follow',
    aiOffline: source?.toggles?.aiOffline() ?? false,
    loudRoom: source?.toggles?.loudRoom() ?? false,
    status: [`source ${source?.kind}${source?.kind === 'follow' ? ` · link ${ui.link}` : ''}`, ...recent.slice(-4)],
  };
}

function render(snap) {
  mirror.render(lensModel(snap, { panel: 'main', settings: {}, tzOffset: null }));
  hud.render(snap, hudContext());
  modePill();
  if (ui.operator) overlays.renderOperator(true, operatorLines());
}

function react(prev, snap) {
  if (!prev) return;
  if (snap.busy === 'scan' && prev.busy !== 'scan') audio.sound('scan');
  if (snap.busy === 'bench' && prev.busy !== 'bench') audio.sound('scan');
  const e = snap.effect;
  if (e && e.seq !== prev.effect?.seq) {
    const p = e.presentation;
    audio.sound(p.sound);
    audio.say(p.speak, p.tone === 'stop');
    if (e.outcome.code === 'target' && e.outcome.labelCheck === 'pending' && !e.outcome.repeat) setTimeout(() => audio.sound('ai'), AI_SOUND_DELAY_MS);
  }
  if (!snap.state.verified) overlays.hideVerified();
}

function onSnapshot(snap) {
  const prev = last;
  last = snap;
  feed.frames += 1;
  feed.lastAt = Date.now();
  react(prev, snap);
  render(snap);
  stepper.onSnapshot(snap);
}

/** A source that was switched away from can still deliver late snapshots (a label read in flight): drop them. */
function useSource(kind) {
  autopilot.stop();
  stepper.reset();
  source?.stop();
  last = null;
  feed.frames = 0;
  feed.lastAt = null;
  overlays.hideVerified();
  ui.link = kind === 'follow' ? 'waiting' : 'off';
  audio.setEnabled(kind === 'sim');
  log('audio', kind === 'sim' ? 'sound on for the simulation' : 'sound off while following the glasses');
  const mine = (snap) => {
    if (source === next) onSnapshot(snap);
    else log('source', 'dropped a snapshot from the previous source');
  };
  const next =
    kind === 'follow'
      ? createFollow({ log, onSnapshot: mine, onLink: (state) => source === next && ((ui.link = state), modePill()) })
      : createSim({ log, clock: now, onSnapshot: mine });
  source = next;
  log('source', kind);
  source.start();
  if (kind === 'follow' && !last) render(waitingSnapshot());
  modePill();
}

/** An empty run with every capability off, shown until the glasses send their own screen. */
function waitingSnapshot() {
  let first = null;
  createSim({ log: () => {}, clock: now, onSnapshot: (snap) => (first ??= snap) }).start();
  const off = { mode: 'off', ok: false, detail: 'waiting for glasses' };
  return { ...first, inputs: { voice: false, nod: false }, caps: { voice: off, camera: off, vision: off, link: off } };
}

const autopilot = createAutopilot({
  beats: DEMO_BEATS,
  getSource: () => source,
  getSnapshot: () => last,
  log,
  onBeat: (beat) => {
    if (beat.seedAt) seedTo(beat.seedAt);
    if (beat.kind === 'title') {
      overlays.hideVerified();
      overlays.toggleTitle(true);
    } else overlays.toggleTitle(false);
    if (beat.kind === 'qr' && last?.state.verified && !overlays.verifiedOpen) overlays.showVerified(last.state);
    modePill();
  },
  onEnd: () => {
    modePill();
    if (ui.operator) overlays.renderOperator(true, operatorLines());
  },
});

const say = (text) => source.command({ type: 'say', text });

const RUN_STEPS = [...PLAYBOOK, { qr: true }];

function performStep(step) {
  if (!step.qr) sendStep(source, step);
  else if (last?.state.verified) overlays.showVerified(last.state);
  else log('step', 'record QR skipped: the practical is not verified');
}

const stepper = createStepper({ steps: RUN_STEPS, perform: performStep, isBusy: working, log });

function stepRun() {
  if (autopilot.running) return log('step', 'autopilot is running: A stops it');
  if (source.kind === 'follow') {
    if (ui.link === 'live') return log('step', 'following the glasses live: G switches to the simulation');
    overlays.toast('WAITING FOR GLASSES');
    return log('step', 'glasses not live: still following them');
  }
  stepper.press(last);
}

function onKey(e) {
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
  audio.unlock();
  modePill();
  const k = e.key;
  const lower = k.length === 1 ? k.toLowerCase() : k;
  const target = last?.state.target;
  let handled = true;
  const shiftedDigit = e.shiftKey && /^Digit[1-9]$/.test(e.code) ? Number(e.code.slice(5)) : 0;
  if (shiftedDigit && shiftedDigit <= TUBES.length) {
    source.command({ type: 'check', codes: [TUBES[shiftedDigit - 1].code] });
  } else if (/^[1-9]$/.test(k) && Number(k) <= TUBES.length) {
    const tube = TUBES[Number(k) - 1];
    source.command({ type: 'mockNext', tag: tube.tag });
    source.command({ type: 'check' });
  } else if (k === ' ') stepRun();
  else if (k === 'Enter') source.command({ type: 'tap' });
  else if (k === 'Escape') {
    overlays.hideVerified();
    overlays.toggleTitle(false);
    ui.operator = false;
    overlays.renderOperator(false);
  } else {
    switch (lower) {
      case 'l':
        say('start run');
        break;
      case 'b':
        say('bench scan');
        break;
      case 'c':
        say('check');
        break;
      case 'd':
        say(`${target ? target.well : 'A1'} done`);
        break;
      case 's':
        say('set aside');
        break;
      case 'f':
        say('finish run');
        break;
      case 'h':
        say('help');
        break;
      case 'n':
        source.command({ type: 'check', codes: [] });
        break;
      case 'm':
        source.command({ type: 'check', codes: [TUBES[0].code, TUBES[1].code] });
        break;
      case 'y':
        source.command({ type: 'nod' });
        break;
      case 'r':
        autopilot.stop();
        stepper.reset();
        overlays.hideVerified();
        source.command({ type: 'reset' });
        break;
      case 'a':
        stepper.reset();
        if (autopilot.running) autopilot.stop();
        else autopilot.start();
        break;
      case 'k':
        seed.on = !seed.on;
        seedTo('10:40:00');
        overlays.toast(seed.on ? 'SEEDED CLOCK 10:40' : 'REAL CLOCK');
        break;
      case 't':
        overlays.toggleTitle();
        break;
      case 'q':
        if (last?.state.verified) overlays.verifiedOpen ? overlays.hideVerified() : overlays.showVerified(last.state);
        else overlays.toast('FINISH THE PRACTICAL FIRST');
        break;
      case 'v':
        audio.setEnabled(!audio.enabled);
        overlays.toast(audio.enabled ? 'STAGE SOUND ON' : 'STAGE SOUND OFF');
        break;
      case 'g':
        if (following) {
          overlays.toast('LOCKED TO THE GLASSES · THE SIMULATION IS /stage/?mode=sim');
          log('stage', 'G ignored: this page was opened to follow the glasses');
          break;
        }
        useSource(source.kind === 'follow' ? 'sim' : 'follow');
        overlays.toast(source.kind === 'follow' ? 'FOLLOWING THE GLASSES' : 'SIMULATION');
        break;
      case 'x':
      case 'z':
        if (lower === 'x') {
          const on = !source.toggles.aiOffline();
          source.setAiOffline(on);
          overlays.toast(on ? 'AI OFFLINE' : 'AI ONLINE');
        } else {
          const on = !source.toggles.loudRoom();
          source.setLoudRoom(on);
          overlays.toast(on ? 'LOUD ROOM · VOICE OFF' : 'VOICE ON');
        }
        break;
      case 'o':
        ui.operator = !ui.operator;
        overlays.renderOperator(ui.operator, operatorLines());
        break;
      default:
        handled = false;
    }
  }
  if (handled) {
    e.preventDefault();
    log('key', k === ' ' ? 'Space' : k);
    modePill();
    if (ui.operator) overlays.renderOperator(true, operatorLines());
  }
}
addEventListener('keydown', onKey);
addEventListener('pointerdown', () => {
  audio.unlock();
  modePill();
});

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Phones scan the run-record QR, so it must not point at localhost. */
async function chooseReportBase() {
  const given = params.get('report');
  if (given) {
    if (/^https?:\/\//i.test(given) && URL.canParse?.(given) !== false) return given;
    log('qr', `ignored ?report=${given}: not an http(s) address`);
    overlays.toast('BAD ?report= · QR USES THIS PAGE');
  }
  if (!LOCAL_HOSTS.has(location.hostname)) return null;
  try {
    const status = await (await fetch('/link/status')).json();
    if (Array.isArray(status.lan) && status.lan.length) {
      log('qr', `run record via ${status.lan[0]} (this laptop: ${status.lan.join(', ')})`);
      return `${status.lan[0]}/stage/report.html`;
    }
  } catch (err) {
    log('qr', `no stage server status: ${err.message}`);
  }
  log('qr', 'no LAN address: phones cannot open the run-record QR');
  overlays.toast('QR POINTS AT LOCALHOST · PHONES CANNOT OPEN IT');
  return null;
}
chooseReportBase().then((base) => overlays.setReportBase(base));

const following = params.get('mode') !== 'sim';
useSource(following ? 'follow' : 'sim');
setInterval(() => hud.tick(hudContext()), 250);
if (params.get('title') === '1') overlays.toggleTitle(true);
log('stage', `ready (source ${source.kind}, seeded clock ${seed.on ? 'on' : 'off'})`);
