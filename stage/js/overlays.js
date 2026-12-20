// stage/js/overlays.js
// Full-screen moments on the capture view: the verified card with the run-record QR, the title card, the
// operator key panel and short toasts.

import { encodeReport } from '../core/report.js';
import { clock } from '../core/present.js';
import { qrSvg } from './qr.js';

const TOAST_MS = 1800;
const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** z is the stage's UTC offset at run time, so a phone in another zone shows the bench's clock times. */
export function reportUrl(state, base, here = typeof location !== 'undefined' ? location.href : 'http://localhost/stage/') {
  let url;
  try {
    url = new URL(base || 'report.html', here);
  } catch {
    url = new URL('report.html', here);
  }
  const z = new Date(state.lockedAt ?? Date.now()).getTimezoneOffset();
  url.hash = `r=${encodeReport(state)}&z=${z}`;
  return url.toString();
}

function duration(state) {
  if (!state.lockedAt || !state.verified) return '--:--';
  const sec = Math.max(0, Math.round((state.verified.at - state.lockedAt) / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

function countUp(node, to, ms = 900) {
  const started = performance.now();
  const step = () => {
    const k = Math.min(1, (performance.now() - started) / ms);
    node.textContent = String(Math.round((1 - Math.pow(1 - k, 3)) * to));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function createOverlays({ log = () => {}, reportBase: initialBase = null } = {}) {
  let reportBase = initialBase;
  const $ = (id) => document.getElementById(id);
  let toastTimer = null;

  return {
    setReportBase(base) {
      reportBase = base;
    },

    showVerified(state) {
      const el = $('verified-overlay');
      const url = reportUrl(state, reportBase);
      const done = state.wells.filter((w) => w.status === 'done').length;
      el.innerHTML = `<div class="verified-card">
        <svg class="stamp" viewBox="0 0 200 200"><circle cx="100" cy="100" r="92"></circle><path d="M58 104 L88 134 L144 72"></path></svg>
        <div class="main">
          <div class="title">PRACTICAL ${esc(state.runId)} VERIFIED</div>
          <div class="sub">Plate ${esc(state.plate)} · signed off by ${esc(state.verified.by)} at ${esc(clock(state.verified.at))} · sent to the lab record</div>
          <div class="stats">
            <div class="stat"><div class="num green" data-to="${done}">0</div><div class="lbl">WELLS DONE OF ${state.wells.length}</div></div>
            <div class="stat"><div class="num red" data-to="${state.setAside.length}">0</div><div class="lbl">CONTAINERS STOPPED</div></div>
            <div class="stat"><div class="num">${esc(duration(state))}</div><div class="lbl">TIME</div></div>
          </div>
        </div>
        <div class="qr-box"><div class="qr">${qrSvg(url, { ecc: 'L' })}</div><div class="cap">SCAN FOR THE PRACTICAL RECORD</div><div class="small">Made-up demo data</div></div>
      </div>`;
      el.hidden = false;
      for (const node of el.querySelectorAll('[data-to]')) countUp(node, Number(node.dataset.to));
      log('overlay', `verified, record ${url.length} chars: ${url}`);
    },

    hideVerified() {
      $('verified-overlay').hidden = true;
    },

    get verifiedOpen() {
      return !$('verified-overlay').hidden;
    },

    toggleTitle(force) {
      const el = $('title-overlay');
      const show = typeof force === 'boolean' ? force : el.hidden;
      if (show) {
        el.innerHTML = `<div class="big">BENCH <span>CHECK</span></div>
          <div class="tag">Right bottle. Right well. Hands free.</div>
          <div class="cards">
            <div class="card"><div class="n">185</div><div class="d">injuries in 130 US college lab incidents, 2001 to 2018</div><div class="src">US Chemical Safety Board and ACS, 2018</div></div>
            <div class="card"><div class="n">45,512</div><div class="d">US poisonings from chemicals moved into another container, 2007 to 2017</div><div class="src">Carpenter et al., Clin Toxicol 2021</div></div>
            <div class="card"><div class="n">1 : 25</div><div class="d">most students one TA should supervise in a chemistry teaching lab</div><div class="src">ACS Guidelines for Bachelor's Programs 2015</div></div>
          </div>
          <div class="foot">ROKID GLASSES · VOICE · NOD · CAMERA · RULES ON THE GLASSES · AI LABEL CHECK</div>`;
      }
      el.hidden = !show;
      return show;
    },

    renderOperator(open, lines) {
      const el = $('operator');
      el.hidden = !open;
      if (!open) return;
      const key = (k, label, on = false) => `<div class="key${on ? ' on' : ''}"><kbd>${esc(k)}</kbd><span>${esc(label)}</span></div>`;
      el.innerHTML = `<h2>PRACTICAL</h2><div class="keys">
          ${key('B', 'scan the bench')}${key('L', 'start run')}${key('1-4', 'check container 1 to 4')}
          ${key('C', 'check next scripted container')}${key('D', 'say "<well> done"')}
          ${key('Space', 'next step of the demo run')}${key('Y', 'nod to confirm')}${key('Enter', 'tap the glasses')}
          ${key('S', 'set aside')}${key('F', 'finish run')}
          ${key('H', 'help')}${key('R', 'reset run')}
        </div>
        <h2>EDGE CASES</h2><div class="keys">
          ${key('N', 'no read')}${key('M', 'two labels in view')}${key('Shift+1-4', 'laptop reads container 1 to 4')}
          ${key('X', 'AI offline', lines.aiOffline)}${key('Z', 'loud room: voice off', lines.loudRoom)}
        </div>
        <h2>SHOW</h2><div class="keys">
          ${key('A', 'autopilot', lines.autopilot)}${key('K', 'seeded clock 10:40', lines.seeded)}
          ${key('T', 'title card')}${key('Q', 'run record QR')}
          ${key('V', 'stage sound', lines.sound)}${key('G', 'follow the glasses', lines.follow)}
          ${key('O', 'this panel')}${key('Esc', 'close cards')}
        </div>
        <div class="state">${lines.status.map(esc).join('<br>')}</div>`;
    },

    toast(text) {
      const el = $('toast');
      el.textContent = text;
      el.hidden = false;
      el.style.animation = 'none';
      void el.offsetWidth;
      el.style.animation = '';
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => (el.hidden = true), TOAST_MS);
    },
  };
}
