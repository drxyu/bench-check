// stage/js/mirror.js
// The lens mirror: the glasses' main screen rebuilt in HTML from the same lens model and the same CSS
// (core/lens-mirror.css). Each region is replaced only when its markup changes, so CSS entry animations
// play once per change, as on the glasses.

const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function topHtml(m) {
  if (m.screen === 'stop') return '';
  const chips = m.chips.map((c) => `<div class="${esc(c.cls)}"><div class="chip-text">${esc(c.id)}</div></div>`).join('');
  return `<div class="top">
    <div class="top-left"><div class="run">${esc(m.run)}</div>${
      m.locked ? '<div class="lock"><img class="lock-icon" src="core/icons/lock.svg" alt=""><div class="lock-text">LOCKED</div></div>' : ''
    }</div>
    <div class="top-right">${chips}${m.locked ? `<div class="count">${esc(m.progress)}</div>` : ''}</div>
  </div>`;
}

/** A container outline with its label, as the lens draws it: the icon file plus the label on top. */
const boxHtml = (c, label = c.num, icon = c.shape) =>
  `<div class="${esc(c.boxCls)}"><img class="cimg" src="core/icons/c-${esc(icon)}.svg" alt=""><div class="cnum-row"><div class="cnum">${esc(label)}</div></div></div>`;

const wellsHtml = (wells) =>
  wells
    .map((w) => `<div class="${esc(w.cls)}">${boxHtml(w, w.id, w.icon)}</div>`)
    .join('');

function screenHtml(m) {
  switch (m.screen) {
    case 'standby':
      return `<div class="screen standby"><div class="brand">BENCH CHECK</div><div class="tagline">RIGHT BOTTLE · RIGHT WELL</div>
        <div class="boot-row"><div class="boot-well b1"></div><div class="boot-well b2"></div><div class="boot-well b3"></div><div class="boot-well b4"></div></div>
        <div class="standby-run">${esc(m.standbyLine)}</div></div>`;
    case 'locked':
      return `<div class="screen locked-flash"><img class="big-lock" src="core/icons/lock.svg" alt=""><div class="locked-title">${esc(m.lockedTitle)}</div><div class="locked-sub">${esc(m.lockedSub)}</div></div>`;
    case 'ready': {
      const ctrls = m.controls.map((c) => `<div class="ctrl"><div class="ctrl-id">${esc(c.id)}</div></div>`).join('');
      return `<div class="screen ready"><div class="step">${esc(m.step)}</div>
        <div class="strip">${wellsHtml(m.wells)}<div class="ctrl-group"><div class="ctrl-label">CTRL</div>${ctrls}</div></div>
        <div class="mini-reticle"><div class="mc mc-tl"></div><div class="mc mc-tr"></div><div class="mc mc-bl"></div><div class="mc mc-br"></div></div></div>`;
    }
    case 'scan':
      return `<div class="screen scan"><div class="reticle"><div class="rc rc-tl"></div><div class="rc rc-tr"></div><div class="rc rc-bl"></div><div class="rc rc-br"></div><div class="sweep"></div></div><div class="scan-text">READING LABEL</div></div>`;
    case 'benchscan':
      return `<div class="screen benchscan"><div class="wide-reticle"><div class="rc rc-tl"></div><div class="rc rc-tr"></div><div class="rc rc-bl"></div><div class="rc rc-br"></div><div class="sweep-x"></div></div><div class="scan-text">SCANNING BENCH</div></div>`;
    case 'bench': {
      const tubes = m.bench.tubes
        .map((t) => `<div class="${esc(t.cls)}">${boxHtml(t)}<div class="btube-id">${esc(t.sample)}</div><div class="btube-tag"><div class="btube-verdict">${esc(t.verdict)}</div></div></div>`)
        .join('');
      return `<div class="screen bench"><div class="bench-title">${esc(m.bench.title)}</div><div class="rack">${tubes}</div>
        <div class="${esc(m.bench.summaryCls)}">${esc(m.bench.summary)}</div>${m.bench.more ? `<div class="bench-more">${esc(m.bench.more)}</div>` : ''}</div>`;
    }
    case 'target':
      return `<div class="screen target"><div class="target-head"><div class="target-id"><div class="sample">${esc(m.target.sample)}</div><div class="on-run">${esc(m.target.name)}</div></div></div>
        <div data-slot="ai"></div>
        <div class="load-label">${esc(m.target.heading)}</div>${boxHtml(m.target, m.target.well, `${m.target.shape}-big`)}
        <div class="strip strip-small">${wellsHtml(m.wells)}</div></div>`;
    case 'confirmed':
      return `<div class="screen confirmed"><div class="burst"></div><div class="confirm-ring"><div class="confirm-well">${esc(m.flashWell)}</div></div>
        <div class="tick-row"><div class="tick"></div><div class="confirm-text">${esc(m.flashText)}</div></div></div>`;
    case 'stop':
      return `<div class="screen stop"><div class="stop-frame"></div><img class="warn" src="core/icons/warn.svg" alt=""><div class="stop-word">STOP</div>
        <div class="stop-reason-row">${boxHtml(m.stop)}${m.stop.ai ? '<div class="ai-chip"><div class="ai-chip-text">AI</div></div>' : ''}<div class="stop-reason">${esc(m.stop.reason)}</div></div>
        <div class="stop-detail">${esc(m.stop.detail)}</div><div class="no-pipette"><div class="no-pipette-text">${esc(m.stop.warn)}</div></div>
        <div class="stop-action">${esc(m.stop.action)}</div></div>`;
    case 'verified':
      return `<div class="screen verified"><div class="ring-box">
          <svg class="ring-svg" viewBox="0 0 132 132"><circle class="ring-track" cx="66" cy="66" r="56"></circle><circle class="ring-arc" cx="66" cy="66" r="56"></circle></svg>
          <div class="ring-count" data-count>0/0</div></div>
        <div class="verified-text"><div class="verified-title">${esc(m.verified.title)}</div><div class="verified-line">${esc(m.verified.line)}</div>
          <div class="verified-next">${esc(m.verified.next)}</div><div class="tick-row small"><div class="tick tick-small"></div><div class="verified-footer">${esc(m.verified.footer)}</div></div></div></div>`;
    default:
      return '';
  }
}

export function screenKey(m) {
  if (m.screen === 'target') return `target|${m.target.boxCls}|${m.target.sample}|${m.target.well}|${m.target.heading}|${m.wells.map((w) => `${w.cls}:${w.icon}`).join(',')}`;
  if (m.screen === 'confirmed') return `confirmed|${m.flashWell}|${m.flashText}`;
  return `${m.screen}|${screenHtml(m)}`;
}

const aiHtml = (m) => (m.aiBadge ? `<div class="${esc(m.aiBadge.cls)}"><div class="ai-dot"></div><div class="ai-text">${esc(m.aiBadge.text)}</div></div>` : '');
const noticeHtml = (m) => (m.notice ? `<div class="${esc(m.notice.cls)}"><div class="notice-text">${esc(m.notice.text)}</div></div>` : '');
const footHtml = (m) =>
  m.screen === 'stop' ? '' : `<div class="foot">${m.heard ? `<div class="${esc(m.heard.cls)}">${esc(m.heard.text)}</div>` : ''}<div class="prompt">${esc(m.prompt)}</div></div>`;

export function createMirror(root, { log = () => {} } = {}) {
  root.innerHTML = '<div class="lens"><div data-slot="top"></div><div class="body" data-slot="body"></div><div data-slot="notice"></div><div data-slot="foot"></div></div>';
  const slot = (name, scope = root) => scope.querySelector(`[data-slot="${name}"]`);
  const last = { top: null, body: null, ai: null, notice: null, foot: null };
  let countTimer = null;

  function put(name, el, html) {
    if (last[name] === html || !el) return false;
    last[name] = html;
    el.innerHTML = html;
    return true;
  }

  function countUp(el, total) {
    clearInterval(countTimer);
    const started = performance.now();
    countTimer = setInterval(() => {
      const k = Math.min(1, (performance.now() - started) / 900);
      el.textContent = `${Math.round((1 - Math.pow(1 - k, 3)) * total)}/${total}`;
      if (k >= 1) clearInterval(countTimer);
    }, 30);
  }

  return {
    render(m) {
      put('top', slot('top'), topHtml(m));
      const key = screenKey(m);
      if (last.bodyKey !== key) {
        last.bodyKey = key;
        last.ai = null;
        slot('body').innerHTML = screenHtml(m);
        log('mirror', `screen ${m.screen}`);
        if (m.screen === 'verified') {
          const total = Number(String(m.progress).split('/')[1]) || 0;
          countUp(root.querySelector('[data-count]'), total);
        }
      }
      if (m.screen === 'target') put('ai', slot('ai', slot('body')), aiHtml(m));
      put('notice', slot('notice'), noticeHtml(m));
      put('foot', slot('foot'), footHtml(m));
    },
  };
}
