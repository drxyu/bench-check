<script type="application/json" def>
{
  "navigationBarTitleText": "Bench Check",
  "disableScroll": true
}
</script>

<script setup>
// glasses/pages/run/index.ink
// The Bench Check lens: one page whose states are standby, bench scan, ready, scan, target, confirmed, STOP and verified,
// plus side panels (plate map, log, system switches) on swipe. Logic lives in lib/controller.js.

import wx from 'wx';
import { createController, NOTICE_MS } from '../../lib/core/controller.js';
import { createCaps } from '../../lib/caps/index.js';
import { createSettings, deviceStorage, SETTING_ITEMS } from '../../lib/core/settings.js';
import { lensModel, PANELS } from '../../lib/core/lens-model.js';
import { log, recentLogs, onLog } from '../../lib/log.js';
import { BUILD, LINK_URL, TZ_OFFSET_MIN } from '../../lib/config.js';
import { TUBES } from '../../lib/core/scenario.js';

const NOD_MIN_CONFIDENCE = 0.6;
const LOAD_GUARD_MS = 1000;
const RING_MS = 900;
const SYS_ROWS = SETTING_ITEMS.length + 2;
const BACK_CONFIRM_MS = NOTICE_MS;

function runtimeVersion() {
  try {
    if (typeof navigator !== 'undefined' && navigator.versions && navigator.versions.ink) return String(navigator.versions.ink);
  } catch {
    // unknown host
  }
  return '';
}

export default {
  data: {
    screen: 'standby',
    panel: 'main',
    run: '',
    locked: false,
    progress: '',
    lockedTitle: '',
    lockedSub: '',
    standbyLine: '',
    plateTitle: '',
    step: '',
    chips: [],
    wells: [],
    controls: [],
    prompt: '',
    target: null,
    aiBadge: null,
    bench: null,
    stop: null,
    verified: null,
    notice: null,
    heard: null,
    flashWell: '',
    flashText: '',
    panelDots: [],
    plateRows: [],
    logLines: [],
    sysItems: [],
    buildLine: '',
    ringCount: '0/4',
  },

  onLoad() {
    this.loadedAt = Date.now();
    this.handledKeys = new Set();
    this.ui = { panel: 'main', sysFocus: 0, resetArmed: false };
    this.lastSnap = null;
    this.renderQueued = false;
    this.ringRaf = null;
    this.ringShownFor = null;
    this.backArmedAt = 0;
    this.nodReady = false;
    log('page', `load build ${BUILD} ink ${runtimeVersion() || '?'}`);

    this.settings = createSettings({ storage: deviceStorage(wx), log, defaults: { link: LINK_URL ? 'on' : 'off' } });
    this.caps = createCaps({
      settings: this.settings,
      log,
      linkUrl: LINK_URL,
      onUtterance: (text, source) => this.controller && this.controller.hear(text, source),
      onCommand: (cmd) => this.onOperatorCommand(cmd),
      onVoiceChange: () => this.controller && this.controller.emit(),
    });
    this.caps.nod = { active: () => this.nodReady };
    this.controller = createController({
      caps: this.caps,
      settings: this.settings,
      log,
      onChange: (snap) => this.queueRender(snap),
    });
    this.settings.onChange((key) => {
      if (key === 'voice') this.caps.voice.restart();
      if (key === 'link') this.caps.link.sync();
      this.controller.emit();
    });
    this.offLog = onLog(() => {
      if (this.ui.panel === 'log') this.queueRender(this.lastSnap);
    });

    this.startNod();

    this.caps.link.sync();
    this.caps.voice.ensure({ gesture: false });
    this.controller.emit();
  },

  /** Nod is offered on the lens only once head tracking has actually started. */
  startNod() {
    const failed = (err) => {
      this.nodReady = false;
      log('page', `world awareness failed: ${String(err?.message || err)}`);
      if (this.controller) this.controller.emit();
    };
    try {
      if (typeof this.enableWorldAwareness !== 'function') {
        log('page', 'enableWorldAwareness unavailable: nod off');
        return;
      }
      const started = this.enableWorldAwareness({ mode: 'normal' });
      const ready = () => {
        this.nodReady = true;
        log('page', 'world awareness on (nod)');
        if (this.controller) this.controller.emit();
      };
      if (started && typeof started.then === 'function') started.then(ready, failed);
      else ready();
    } catch (err) {
      failed(err);
    }
  },

  onReady() {
    log('page', 'ready');
    this.controller.emit();
  },

  async onShow() {
    log('page', 'show');
    this.caps.camera.resume();
    this.caps.voice.ensure({ gesture: false });
    try {
      if (typeof this.setPreferredStatusBarVisibility === 'function') await this.setPreferredStatusBarVisibility('hidden');
    } catch (err) {
      log('page', `status bar: ${String(err?.message || err)}`);
    }
  },

  onHide() {
    log('page', 'hide: mic and camera paused');
    this.caps.voice.stop();
    this.caps.camera.suspend();
  },

  onUnload() {
    log('page', 'unload');
    if (this.offLog) this.offLog();
    if (this.ringRaf !== null) cancelAnimationFrame(this.ringRaf);
    this.caps.voice.stop();
    this.caps.camera.release();
    this.caps.vision.release();
    this.caps.link.stop();
    this.caps.speaker.release();
  },

  onTargetChanged(target, prev) {
    log('page', `target ${prev} -> ${target}`);
  },

  queueRender(snap) {
    if (snap) this.lastSnap = snap;
    if (this.renderQueued || !this.lastSnap) return;
    this.renderQueued = true;
    setTimeout(() => {
      this.renderQueued = false;
      this.render();
    }, 0);
  },

  render() {
    const ui = {
      ...this.ui,
      settings: this.settings.all(),
      logs: recentLogs(9),
      build: BUILD,
      runtime: runtimeVersion(),
      mockNext: this.caps.camera.mock.peek(),
      tzOffset: TZ_OFFSET_MIN,
    };
    const model = lensModel(this.lastSnap, ui);
    this.setData(model, () => this.afterRender(model));
  },

  afterRender(model) {
    if (model.screen !== 'verified' || model.panel !== 'main') {
      this.ringShownFor = null;
      return;
    }
    const key = model.verified && model.verified.at;
    if (this.ringShownFor === key) return;
    this.ringShownFor = key;
    setTimeout(() => this.animateRing(), 0);
  },

  animateRing() {
    const total = this.lastSnap.view.progress.total;
    const started = Date.now();
    const step = () => {
      const k = Math.min(1, (Date.now() - started) / RING_MS);
      const eased = 1 - Math.pow(1 - k, 3);
      this.drawRing(eased);
      const count = Math.round(eased * total);
      if (this.data.ringCount !== `${count}/${total}`) this.setData({ ringCount: `${count}/${total}` });
      this.ringRaf = k < 1 ? requestAnimationFrame(step) : null;
    };
    this.ringRaf = requestAnimationFrame(step);
  },

  drawRing(p) {
    let ctx = null;
    try {
      ctx = wx.createCanvasContext('ring');
    } catch (err) {
      log('page', `ring canvas: ${String(err?.message || err)}`);
    }
    if (!ctx) return;
    const c = 66;
    const r = 56;
    ctx.clearRect(0, 0, 132, 132);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(64,255,94,0.24)';
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#40ff5e';
    ctx.beginPath();
    ctx.arc(c, c, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.001, p));
    ctx.stroke();
    ctx.flush();
  },

  setPanel(panel) {
    this.ui.panel = panel;
    this.ui.resetArmed = false;
    log('page', `panel ${panel}`);
    this.queueRender();
  },

  shiftPanel(delta) {
    const i = PANELS.indexOf(this.ui.panel);
    this.setPanel(PANELS[(i + delta + PANELS.length) % PANELS.length]);
  },

  activateSystemItem() {
    const i = this.ui.sysFocus;
    if (i < SETTING_ITEMS.length) {
      this.settings.cycle(SETTING_ITEMS[i].key);
      if (SETTING_ITEMS[i].key === 'voice') this.caps.voice.ensure();
    } else if (i === SETTING_ITEMS.length) {
      const order = TUBES.map((t) => t.tag);
      const next = order[(order.indexOf(this.caps.camera.mock.peek()) + 1) % order.length];
      this.caps.camera.mock.setNext(next);
    } else if (this.ui.resetArmed) {
      this.ui.resetArmed = false;
      this.controller.reset();
      this.setPanel('main');
      return;
    } else {
      this.ui.resetArmed = true;
    }
    this.queueRender();
  },

  onOperatorCommand(cmd) {
    if (cmd && cmd.type === 'mockNext') {
      this.caps.camera.mock.setNext(cmd.tag);
      this.queueRender();
      return;
    }
    this.controller.command(cmd);
  },

  onKeyDown(event) {
    const code = event && event.code;
    log('key', `down ${code}`);
    if (code === 'Enter' && Date.now() - this.loadedAt < LOAD_GUARD_MS) {
      this.handledKeys.add(code);
      return;
    }
    const panel = this.ui.panel;
    if (code === 'Enter') {
      this.handledKeys.add(code);
      this.caps.voice.ensure();
      if (panel === 'system') this.activateSystemItem();
      else if (panel !== 'main') this.setPanel('main');
      else this.controller.tap('tap');
    } else if (code === 'GlobalHook') {
      this.handledKeys.add(code);
      this.caps.voice.ensure();
      if (panel !== 'main') this.setPanel('main');
      else this.controller.tap('button');
    } else if (code === 'ArrowDown' || code === 'ArrowUp') {
      this.handledKeys.add(code);
      const delta = code === 'ArrowDown' ? 1 : -1;
      if (panel === 'system') {
        const next = this.ui.sysFocus + delta;
        if (next < 0) this.shiftPanel(-1);
        else if (next >= SYS_ROWS) this.shiftPanel(1);
        else {
          this.ui.sysFocus = next;
          this.ui.resetArmed = false;
          this.queueRender();
        }
      } else {
        this.shiftPanel(delta);
        if (this.ui.panel === 'system') this.ui.sysFocus = 0;
      }
    } else if (code === 'Backspace' && panel !== 'main') {
      this.handledKeys.add(code);
      this.setPanel('main');
    } else if (code === 'Backspace') {
      const s = this.controller.state;
      if (s.locked && !s.verified && Date.now() - this.backArmedAt > BACK_CONFIRM_MS) {
        this.handledKeys.add(code);
        this.backArmedAt = Date.now();
        log('page', 'back during a run: asking again before leaving');
        this.controller.notify('RUN IN PROGRESS · BACK AGAIN TO EXIT', 'warn');
      } else {
        log('page', 'back: leaving the app');
      }
    }
  },

  onKeyUp(event) {
    const code = event && event.code;
    if (this.handledKeys.has(code)) {
      this.handledKeys.delete(code);
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
    }
  },

  onVoiceWakeup(event) {
    log('voice', `wakeup ${event && event.type ? event.type : ''}`);
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    this.caps.voice.ensure();
  },

  onHeadGesture(event) {
    const gesture = event && event.gesture;
    const confidence = typeof (event && event.confidence) === 'number' ? event.confidence : 1;
    log('nod', `${gesture} ${confidence}`);
    if (gesture === 'nod' && confidence >= NOD_MIN_CONFIDENCE) this.controller.nod(confidence);
  },
};
</script>

<page>
  <view class="lens">
    <view class="top" ink:if="{{ panel === 'main' && screen !== 'stop' }}">
      <view class="top-left">
        <text class="run">{{ run }}</text>
        <view class="lock" ink:if="{{ locked }}">
          <image class="lock-icon" src="/assets/icons/lock.svg"></image>
          <text class="lock-text">LOCKED</text>
        </view>
      </view>
      <view class="top-right">
        <view class="{{ c.cls }}" ink:for="{{ chips }}" ink:for-item="c" ink:key="id">
          <text class="chip-text">{{ c.id }}</text>
        </view>
        <text class="count" ink:if="{{ locked }}">{{ progress }}</text>
      </view>
    </view>

    <view class="body" ink:if="{{ panel === 'main' }}">
      <view class="screen standby" ink:if="{{ screen === 'standby' }}">
        <text class="brand">BENCH CHECK</text>
        <text class="tagline">RIGHT BOTTLE · RIGHT WELL</text>
        <view class="boot-row">
          <view class="boot-well b1"></view>
          <view class="boot-well b2"></view>
          <view class="boot-well b3"></view>
          <view class="boot-well b4"></view>
        </view>
        <text class="standby-run">{{ standbyLine }}</text>
      </view>

      <view class="screen locked-flash" ink:elif="{{ screen === 'locked' }}">
        <image class="big-lock" src="/assets/icons/lock.svg"></image>
        <text class="locked-title">{{ lockedTitle }}</text>
        <text class="locked-sub">{{ lockedSub }}</text>
      </view>

      <view class="screen ready" ink:elif="{{ screen === 'ready' }}">
        <text class="step">{{ step }}</text>
        <view class="strip">
          <view class="{{ w.cls }}" ink:for="{{ wells }}" ink:for-item="w" ink:key="id">
            <view class="{{ w.boxCls }}">
              <image class="cimg" ink:if="{{ w.icon === 'amber-bottle' }}" src="/assets/icons/c-amber-bottle.svg"></image>
              <image class="cimg" ink:elif="{{ w.icon === 'glass-bottle' }}" src="/assets/icons/c-glass-bottle.svg"></image>
              <image class="cimg" ink:elif="{{ w.icon === 'beaker' }}" src="/assets/icons/c-beaker.svg"></image>
              <image class="cimg" ink:elif="{{ w.icon === 'flask' }}" src="/assets/icons/c-flask.svg"></image>
              <image class="cimg" ink:elif="{{ w.icon === 'tube' }}" src="/assets/icons/c-tube.svg"></image>
              <image class="cimg" ink:elif="{{ w.icon === 'amber-bottle-fill' }}" src="/assets/icons/c-amber-bottle-fill.svg"></image>
              <image class="cimg" ink:elif="{{ w.icon === 'glass-bottle-fill' }}" src="/assets/icons/c-glass-bottle-fill.svg"></image>
              <image class="cimg" ink:elif="{{ w.icon === 'beaker-fill' }}" src="/assets/icons/c-beaker-fill.svg"></image>
              <image class="cimg" ink:elif="{{ w.icon === 'flask-fill' }}" src="/assets/icons/c-flask-fill.svg"></image>
              <image class="cimg" ink:elif="{{ w.icon === 'tube-fill' }}" src="/assets/icons/c-tube-fill.svg"></image>
              <view class="cnum-row"><text class="cnum">{{ w.id }}</text></view>
            </view>
          </view>
          <view class="ctrl-group">
            <text class="ctrl-label">CTRL</text>
            <view class="ctrl" ink:for="{{ controls }}" ink:for-item="c" ink:key="id">
              <text class="ctrl-id">{{ c.id }}</text>
            </view>
          </view>
        </view>
        <view class="mini-reticle">
          <view class="mc mc-tl"></view><view class="mc mc-tr"></view>
          <view class="mc mc-bl"></view><view class="mc mc-br"></view>
        </view>
      </view>

      <view class="screen scan" ink:elif="{{ screen === 'scan' }}">
        <view class="reticle">
          <view class="rc rc-tl"></view><view class="rc rc-tr"></view>
          <view class="rc rc-bl"></view><view class="rc rc-br"></view>
          <view class="sweep"></view>
        </view>
        <text class="scan-text">READING LABEL</text>
      </view>

      <view class="screen benchscan" ink:elif="{{ screen === 'benchscan' }}">
        <view class="wide-reticle">
          <view class="rc rc-tl"></view><view class="rc rc-tr"></view>
          <view class="rc rc-bl"></view><view class="rc rc-br"></view>
          <view class="sweep-x"></view>
        </view>
        <text class="scan-text">SCANNING BENCH</text>
      </view>

      <view class="screen bench" ink:elif="{{ screen === 'bench' }}">
        <text class="bench-title">{{ bench.title }}</text>
        <view class="rack">
          <view class="{{ t.cls }}" ink:for="{{ bench.tubes }}" ink:for-item="t" ink:key="id">
            <view class="{{ t.boxCls }}">
              <image class="cimg" ink:if="{{ t.shape === 'amber-bottle' }}" src="/assets/icons/c-amber-bottle.svg"></image>
              <image class="cimg" ink:elif="{{ t.shape === 'glass-bottle' }}" src="/assets/icons/c-glass-bottle.svg"></image>
              <image class="cimg" ink:elif="{{ t.shape === 'beaker' }}" src="/assets/icons/c-beaker.svg"></image>
              <image class="cimg" ink:elif="{{ t.shape === 'flask' }}" src="/assets/icons/c-flask.svg"></image>
              <image class="cimg" ink:elif="{{ t.shape === 'tube' }}" src="/assets/icons/c-tube.svg"></image>
              <view class="cnum-row"><text class="cnum">{{ t.num }}</text></view>
            </view>
            <text class="btube-id">{{ t.sample }}</text>
            <view class="btube-tag"><text class="btube-verdict">{{ t.verdict }}</text></view>
          </view>
        </view>
        <text class="{{ bench.summaryCls }}">{{ bench.summary }}</text>
        <text class="bench-more" ink:if="{{ bench.more }}">{{ bench.more }}</text>
      </view>

      <view class="screen target" ink:elif="{{ screen === 'target' }}">
        <view class="target-head">
          <view class="target-id">
            <text class="sample">{{ target.sample }}</text>
            <text class="on-run">{{ target.name }}</text>
          </view>
        </view>
        <view class="{{ aiBadge.cls }}" ink:if="{{ aiBadge }}">
          <view class="ai-dot"></view>
          <text class="ai-text">{{ aiBadge.text }}</text>
        </view>
        <text class="load-label">{{ target.heading }}</text>
        <view class="{{ target.boxCls }}">
          <image class="cimg" ink:if="{{ target.shape === 'amber-bottle' }}" src="/assets/icons/c-amber-bottle-big.svg"></image>
          <image class="cimg" ink:elif="{{ target.shape === 'glass-bottle' }}" src="/assets/icons/c-glass-bottle-big.svg"></image>
          <image class="cimg" ink:elif="{{ target.shape === 'beaker' }}" src="/assets/icons/c-beaker-big.svg"></image>
          <image class="cimg" ink:elif="{{ target.shape === 'flask' }}" src="/assets/icons/c-flask-big.svg"></image>
          <image class="cimg" ink:elif="{{ target.shape === 'tube' }}" src="/assets/icons/c-tube-big.svg"></image>
          <view class="cnum-row"><text class="cnum">{{ target.well }}</text></view>
        </view>
        <view class="strip strip-small">
          <view class="{{ w.cls }}" ink:for="{{ wells }}" ink:for-item="w" ink:key="id">
            <view class="{{ w.boxCls }}">
              <image class="cimg" ink:if="{{ w.icon === 'amber-bottle' }}" src="/assets/icons/c-amber-bottle.svg"></image>
              <image class="cimg" ink:elif="{{ w.icon === 'glass-bottle' }}" src="/assets/icons/c-glass-bottle.svg"></image>
              <image class="cimg" ink:elif="{{ w.icon === 'beaker' }}" src="/assets/icons/c-beaker.svg"></image>
              <image class="cimg" ink:elif="{{ w.icon === 'flask' }}" src="/assets/icons/c-flask.svg"></image>
              <image class="cimg" ink:elif="{{ w.icon === 'tube' }}" src="/assets/icons/c-tube.svg"></image>
              <image class="cimg" ink:elif="{{ w.icon === 'amber-bottle-fill' }}" src="/assets/icons/c-amber-bottle-fill.svg"></image>
              <image class="cimg" ink:elif="{{ w.icon === 'glass-bottle-fill' }}" src="/assets/icons/c-glass-bottle-fill.svg"></image>
              <image class="cimg" ink:elif="{{ w.icon === 'beaker-fill' }}" src="/assets/icons/c-beaker-fill.svg"></image>
              <image class="cimg" ink:elif="{{ w.icon === 'flask-fill' }}" src="/assets/icons/c-flask-fill.svg"></image>
              <image class="cimg" ink:elif="{{ w.icon === 'tube-fill' }}" src="/assets/icons/c-tube-fill.svg"></image>
              <view class="cnum-row"><text class="cnum">{{ w.id }}</text></view>
            </view>
          </view>
        </view>
      </view>

      <view class="screen confirmed" ink:elif="{{ screen === 'confirmed' }}">
        <view class="burst"></view>
        <view class="confirm-ring">
          <text class="confirm-well">{{ flashWell }}</text>
        </view>
        <view class="tick-row">
          <view class="tick"></view>
          <text class="confirm-text">{{ flashText }}</text>
        </view>
      </view>

      <view class="screen stop" ink:elif="{{ screen === 'stop' }}">
        <view class="stop-frame"></view>
        <image class="warn" src="/assets/icons/warn.svg"></image>
        <text class="stop-word">STOP</text>
        <view class="stop-reason-row">
          <view class="{{ stop.boxCls }}">
            <image class="cimg" ink:if="{{ stop.shape === 'amber-bottle' }}" src="/assets/icons/c-amber-bottle.svg"></image>
            <image class="cimg" ink:elif="{{ stop.shape === 'glass-bottle' }}" src="/assets/icons/c-glass-bottle.svg"></image>
            <image class="cimg" ink:elif="{{ stop.shape === 'beaker' }}" src="/assets/icons/c-beaker.svg"></image>
            <image class="cimg" ink:elif="{{ stop.shape === 'flask' }}" src="/assets/icons/c-flask.svg"></image>
            <image class="cimg" ink:elif="{{ stop.shape === 'tube' }}" src="/assets/icons/c-tube.svg"></image>
            <view class="cnum-row"><text class="cnum">{{ stop.num }}</text></view>
          </view>
          <view class="ai-chip" ink:if="{{ stop.ai }}"><text class="ai-chip-text">AI</text></view>
          <text class="stop-reason">{{ stop.reason }}</text>
        </view>
        <text class="stop-detail">{{ stop.detail }}</text>
        <view class="no-pipette"><text class="no-pipette-text">{{ stop.warn }}</text></view>
        <text class="stop-action">{{ stop.action }}</text>
      </view>

      <view class="screen verified" ink:elif="{{ screen === 'verified' }}">
        <view class="ring-box">
          <canvas id="ring" width="132" height="132" class="ring"></canvas>
          <text class="ring-count">{{ ringCount }}</text>
        </view>
        <view class="verified-text">
          <text class="verified-title">{{ verified.title }}</text>
          <text class="verified-line">{{ verified.line }}</text>
          <text class="verified-next">{{ verified.next }}</text>
          <view class="tick-row small">
            <view class="tick tick-small"></view>
            <text class="verified-footer">{{ verified.footer }}</text>
          </view>
        </view>
      </view>
    </view>

    <view class="panel" ink:if="{{ panel === 'plate' }}">
      <text class="panel-title">{{ plateTitle }}</text>
      <view class="plate">
        <view class="prow" ink:for="{{ plateRows }}" ink:for-item="r" ink:key="id">
          <text class="prow-id">{{ r.id }}</text>
          <view class="{{ pw.cls }}" ink:for="{{ r.wells }}" ink:for-item="pw" ink:key="id"></view>
        </view>
      </view>
      <view class="legend">
        <view class="pw pw-done"></view><text class="legend-text">DONE</text>
        <view class="pw pw-target"></view><text class="legend-text">NEXT</text>
        <view class="pw pw-planned"></view><text class="legend-text">PLANNED</text>
        <view class="pw pw-control"></view><text class="legend-text">CONTROL</text>
      </view>
    </view>

    <view class="panel" ink:if="{{ panel === 'log' }}">
      <text class="panel-title">LOG</text>
      <view class="log-line" ink:for="{{ logLines }}" ink:for-item="l" ink:key="id">
        <text class="log-time">{{ l.time }}</text>
        <text class="log-text">{{ l.text }}</text>
      </view>
    </view>

    <view class="panel" ink:if="{{ panel === 'system' }}">
      <text class="panel-title">SYSTEM · TAP TO CHANGE</text>
      <view class="{{ s.cls }}" ink:for="{{ sysItems }}" ink:for-item="s" ink:key="key">
        <text class="sys-label">{{ s.label }}</text>
        <text class="sys-value">{{ s.value }}</text>
      </view>
      <text class="build">{{ buildLine }}</text>
    </view>

    <view class="dots" ink:if="{{ panel !== 'main' }}">
      <view class="{{ d.cls }}" ink:for="{{ panelDots }}" ink:for-item="d" ink:key="id"></view>
    </view>

    <view class="{{ notice.cls }}" ink:if="{{ notice && panel === 'main' }}">
      <text class="notice-text">{{ notice.text }}</text>
    </view>

    <view class="foot" ink:if="{{ panel === 'main' && screen !== 'stop' }}">
      <text class="{{ heard.cls }}" ink:if="{{ heard }}">{{ heard.text }}</text>
      <text class="prompt">{{ prompt }}</text>
    </view>
  </view>
</page>

<style>
  .lens {
    position: relative;
    width: 480px;
    height: 352px;
    background-color: #000000;
    overflow: hidden;
  }

  .top {
    position: absolute;
    left: 16px;
    right: 16px;
    top: 12px;
    height: 20px;
    display: flex;
    flex-direction: row;
    justify-content: space-between;
    align-items: center;
  }
  .top-left, .top-right { display: flex; flex-direction: row; align-items: center; }
  .run { font-size: 11px; font-weight: 500; color: rgba(64, 255, 94, 0.72); }
  .lock { display: flex; flex-direction: row; align-items: center; margin-left: 8px; }
  .lock-icon { width: 10px; height: 12px; }
  .lock-text { font-size: 10px; color: rgba(64, 255, 94, 0.72); margin-left: 4px; }
  .chip { height: 14px; padding-left: 4px; padding-right: 4px; margin-left: 4px; border-radius: 2px; border-width: 1px; border-style: solid; display: flex; align-items: center; justify-content: center; }
  .chip-text { font-size: 9px; font-weight: 500; }
  .chip-on { border-color: rgba(64, 255, 94, 0.72); }
  .chip-on .chip-text { color: rgba(64, 255, 94, 0.9); }
  .chip-mock { border-color: rgba(64, 255, 94, 0.48); border-style: dashed; }
  .chip-mock .chip-text { color: rgba(64, 255, 94, 0.6); }
  .chip-off { border-color: rgba(64, 255, 94, 0.24); }
  .chip-off .chip-text { color: rgba(64, 255, 94, 0.36); }
  .chip-idle { border-color: rgba(64, 255, 94, 0.3); border-style: dashed; }
  .chip-idle .chip-text { color: rgba(64, 255, 94, 0.4); }
  .count { font-family: monospace; font-size: 13px; font-weight: 500; color: #40ff5e; margin-left: 10px; }

  .body { position: absolute; left: 16px; right: 16px; top: 36px; bottom: 44px; }
  .screen {
    position: absolute;
    left: 0px;
    right: 0px;
    top: 0px;
    bottom: 0px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    animation: enter 320ms cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  .brand { font-size: 30px; font-weight: 500; color: #40ff5e; }
  .tagline { font-size: 11px; font-weight: 500; color: rgba(64, 255, 94, 0.72); margin-top: 6px; }
  .boot-row { display: flex; flex-direction: row; margin-top: 22px; margin-bottom: 22px; }
  .boot-well { width: 26px; height: 26px; border-radius: 9999px; border: 1px solid rgba(64, 255, 94, 0.48); margin-left: 7px; margin-right: 7px; animation: bootfill 4000ms linear infinite; }
  .b2 { animation-delay: 500ms; }
  .b3 { animation-delay: 1000ms; }
  .b4 { animation-delay: 1500ms; }
  .standby-run { font-size: 12px; color: rgba(64, 255, 94, 0.72); }

  .big-lock { width: 40px; height: 45px; animation: lockin 500ms cubic-bezier(0.16, 1, 0.3, 1) both; }
  .locked-title { font-size: 26px; font-weight: 500; color: #40ff5e; margin-top: 14px; }
  .locked-sub { font-size: 12px; color: rgba(64, 255, 94, 0.72); margin-top: 6px; }

  .step { font-size: 12px; color: rgba(64, 255, 94, 0.72); margin-bottom: 22px; }
  .strip { display: flex; flex-direction: row; align-items: center; }
  .well { margin-left: 6px; margin-right: 6px; }
  .well .cimg { opacity: 0.48; }
  .well .cnum { color: rgba(64, 255, 94, 0.72); }
  .well-done .cimg { opacity: 1; }
  .well-done .cnum { color: #40ff5e; }
  .well-target .cimg { opacity: 1; }
  .well-target .cnum { color: #40ff5e; }
  .cbox-well { width: 42px; height: 56px; }
  .cbox-well .cimg { width: 42px; height: 56px; }
  .cbox-well .cnum-row { top: 35px; height: 18px; }
  .cbox-well .cnum { font-size: 15px; line-height: 18px; }
  .ctrl-group { display: flex; flex-direction: column; align-items: center; margin-left: 14px; padding-left: 12px; border-left: 1px solid rgba(64, 255, 94, 0.24); }
  .ctrl-label { font-size: 9px; color: rgba(64, 255, 94, 0.48); margin-bottom: 4px; }
  .ctrl { width: 34px; height: 20px; border-radius: 9999px; background-color: rgba(64, 255, 94, 0.12); border: 1px solid rgba(64, 255, 94, 0.48); margin-bottom: 4px; display: flex; align-items: center; justify-content: center; }
  .ctrl-id { font-size: 9px; color: rgba(64, 255, 94, 0.72); }
  .mini-reticle { position: relative; width: 34px; height: 34px; margin-top: 24px; animation: breathe 4000ms ease-in-out infinite; }
  .mc { position: absolute; width: 9px; height: 9px; border-color: rgba(64, 255, 94, 0.72); border-style: solid; border-width: 0px; }
  .mc-tl { left: 0px; top: 0px; border-left-width: 2px; border-top-width: 2px; }
  .mc-tr { right: 0px; top: 0px; border-right-width: 2px; border-top-width: 2px; }
  .mc-bl { left: 0px; bottom: 0px; border-left-width: 2px; border-bottom-width: 2px; }
  .mc-br { right: 0px; bottom: 0px; border-right-width: 2px; border-bottom-width: 2px; }

  .reticle { position: relative; width: 190px; height: 190px; animation: lockin 320ms cubic-bezier(0.16, 1, 0.3, 1) both; }
  .rc { position: absolute; width: 28px; height: 28px; border-color: #40ff5e; border-style: solid; border-width: 0px; }
  .rc-tl { left: 0px; top: 0px; border-left-width: 2px; border-top-width: 2px; }
  .rc-tr { right: 0px; top: 0px; border-right-width: 2px; border-top-width: 2px; }
  .rc-bl { left: 0px; bottom: 0px; border-left-width: 2px; border-bottom-width: 2px; }
  .rc-br { right: 0px; bottom: 0px; border-right-width: 2px; border-bottom-width: 2px; }
  .sweep { position: absolute; left: 10px; right: 10px; top: 4px; height: 1px; background-color: #40ff5e; animation: sweep 1100ms linear infinite; }
  .scan-text { font-size: 11px; font-weight: 500; color: rgba(64, 255, 94, 0.72); margin-top: 14px; }

  .wide-reticle { position: relative; width: 420px; height: 150px; animation: lockin 320ms cubic-bezier(0.16, 1, 0.3, 1) both; }
  .sweep-x { position: absolute; top: 8px; bottom: 8px; left: 8px; width: 2px; background-color: #40ff5e; box-shadow: 0px 0px 8px #40ff5e; animation: sweepx 900ms ease-in-out infinite alternate; }
  .bench-title { font-size: 11px; font-weight: 500; color: rgba(64, 255, 94, 0.72); margin-bottom: 14px; }
  .rack { display: flex; flex-direction: row; justify-content: center; align-items: flex-start; }
  .btube { width: 56px; display: flex; flex-direction: column; align-items: center; animation: lockin 360ms cubic-bezier(0.16, 1, 0.3, 1) both; }
  .bd1 { animation-delay: 140ms; }
  .bd2 { animation-delay: 280ms; }
  .bd3 { animation-delay: 420ms; }
  .bd4 { animation-delay: 560ms; }
  .bd5 { animation-delay: 700ms; }
  .bd6 { animation-delay: 840ms; }
  .bd7 { animation-delay: 980ms; }
  .cbox { position: relative; }
  .cimg { position: absolute; left: 0px; top: 0px; }
  .cnum-row { position: absolute; left: 0px; right: 0px; display: flex; flex-direction: row; justify-content: center; }
  .cnum { font-weight: 500; color: #40ff5e; }
  .cbox-rack { width: 42px; height: 56px; }
  .cbox-rack .cimg { width: 42px; height: 56px; }
  .cbox-rack .cnum-row { top: 35px; height: 18px; }
  .cbox-rack .cnum { font-size: 15px; line-height: 18px; }
  .cbox-mid { width: 36px; height: 48px; margin-right: 10px; }
  .cbox-mid .cimg { width: 36px; height: 48px; }
  .cbox-mid .cnum-row { top: 30px; height: 15px; }
  .cbox-mid .cnum { font-size: 13px; line-height: 15px; }
  .cbox-big { width: 120px; height: 160px; margin-top: 4px; animation: lockin 320ms cubic-bezier(0.16, 1, 0.3, 1) both; }
  .cbox-big .cimg { width: 120px; height: 160px; }
  .cbox-big .cnum-row { top: 100px; height: 50px; }
  .cbox-big .cnum { font-size: 42px; line-height: 50px; }
  .cbox-big.cshape-tube .cnum { font-size: 22px; }
  .cbox-wait { animation: none; }
  .cbox-wait .cimg { opacity: 0.3; }
  .cbox-wait .cnum { color: rgba(64, 255, 94, 0.3); }
  .btube-id { font-family: monospace; font-size: 10px; color: #40ff5e; margin-top: 6px; }
  .btube-tag { height: 14px; margin-top: 3px; padding-left: 3px; padding-right: 3px; border-radius: 2px; border: 1px solid rgba(64, 255, 94, 0); display: flex; align-items: center; }
  .btube-verdict { font-size: 9px; font-weight: 500; color: rgba(64, 255, 94, 0.72); }
  .btube-flag .cimg { animation: blink 667ms steps(2, jump-none) infinite; }
  .btube-flag .btube-tag { border-color: #40ff5e; }
  .btube-flag .btube-verdict { color: #40ff5e; }
  .bench-sum { font-size: 16px; font-weight: 500; color: #40ff5e; margin-top: 16px; animation: enter 320ms cubic-bezier(0.16, 1, 0.3, 1) 1100ms both; }
  .bench-sum-warn { padding-left: 10px; padding-right: 10px; border-radius: 2px; border: 1px dashed #40ff5e; }
  .bench-more { font-size: 9px; color: rgba(64, 255, 94, 0.48); margin-top: 4px; }

  .target-head { position: absolute; left: 0px; top: 0px; display: flex; flex-direction: row; align-items: center; }
  .target-id { display: flex; flex-direction: row; align-items: baseline; }
  .sample { font-family: monospace; font-size: 16px; font-weight: 500; color: #40ff5e; }
  .on-run { font-size: 11px; color: rgba(64, 255, 94, 0.72); margin-left: 8px; }
  .ai { position: absolute; right: 0px; top: 2px; height: 18px; padding-left: 6px; padding-right: 6px; border-radius: 2px; border-width: 1px; border-style: solid; border-color: rgba(64, 255, 94, 0.72); display: flex; flex-direction: row; align-items: center; }
  .ai-dot { width: 5px; height: 5px; border-radius: 9999px; background-color: #40ff5e; margin-right: 5px; }
  .ai-text { font-size: 10px; font-weight: 500; color: rgba(64, 255, 94, 0.9); }
  .ai-pending .ai-dot { animation: travel 900ms ease-in-out infinite alternate; }
  .ai-dashed { border-style: dashed; border-color: rgba(64, 255, 94, 0.48); }
  .ai-dashed .ai-dot { background-color: rgba(64, 255, 94, 0.36); }
  .load-label { font-size: 11px; font-weight: 500; color: rgba(64, 255, 94, 0.72); margin-top: 10px; }
  .strip-small { align-items: flex-end; margin-top: 8px; }
  .strip-small .well { margin-left: 5px; margin-right: 5px; }
  .strip-small .cbox-well { width: 30px; height: 40px; }
  .strip-small .cbox-well .cimg { width: 30px; height: 40px; }
  .strip-small .cbox-well .cnum-row { top: 25px; height: 13px; }
  .strip-small .cbox-well .cnum { font-size: 11px; line-height: 13px; }
  .strip-small .well-target .cbox-well { width: 36px; height: 48px; }
  .strip-small .well-target .cbox-well .cimg { width: 36px; height: 48px; }
  .strip-small .well-target .cbox-well .cnum-row { top: 30px; height: 15px; }
  .strip-small .well-target .cbox-well .cnum { font-size: 13px; line-height: 15px; }

  .burst { position: absolute; width: 120px; height: 120px; border-radius: 9999px; border: 2px solid #40ff5e; animation: burst 700ms cubic-bezier(0.16, 1, 0.3, 1) both; }
  .confirm-ring { width: 120px; height: 120px; border-radius: 9999px; border: 2px solid #40ff5e; background-color: rgba(64, 255, 94, 0.12); display: flex; align-items: center; justify-content: center; animation: lockin 320ms cubic-bezier(0.16, 1, 0.3, 1) both; }
  .confirm-well { font-size: 44px; font-weight: 500; color: #40ff5e; }
  .tick-row { display: flex; flex-direction: row; align-items: center; margin-top: 18px; }
  .tick { width: 7px; height: 13px; border-color: #40ff5e; border-style: solid; border-width: 0px; border-right-width: 2px; border-bottom-width: 2px; transform: rotate(45deg); margin-right: 10px; margin-top: -4px; }
  .confirm-text { font-size: 16px; font-weight: 500; color: #40ff5e; }

  .stop { top: -36px; bottom: -44px; left: -16px; right: -16px; animation: none; }
  .stop-frame { position: absolute; left: 12px; right: 12px; top: 10px; bottom: 10px; border-radius: 6px; border-width: 2px; border-style: dashed; border-color: #40ff5e; animation: blink 667ms steps(2, jump-none) infinite; }
  .warn { width: 46px; height: 40px; animation: shake 420ms ease-in-out 2; }
  .stop-word { font-size: 84px; font-weight: 500; color: #40ff5e; line-height: 90px; animation: slam 260ms cubic-bezier(0.16, 1, 0.3, 1) both; }
  .stop-reason-row { display: flex; flex-direction: row; align-items: center; }
  .stop-reason { font-size: 18px; font-weight: 500; color: #40ff5e; }
  .ai-chip { height: 16px; padding-left: 4px; padding-right: 4px; border-radius: 2px; border: 1px solid #40ff5e; margin-right: 8px; display: flex; align-items: center; }
  .ai-chip-text { font-size: 10px; font-weight: 500; color: #40ff5e; }
  .stop-detail { font-family: monospace; font-size: 13px; color: rgba(64, 255, 94, 0.72); margin-top: 6px; }
  .no-pipette { margin-top: 12px; padding-left: 10px; padding-right: 10px; height: 20px; border-radius: 2px; border: 1px solid #40ff5e; display: flex; align-items: center; }
  .no-pipette-text { font-size: 11px; font-weight: 500; color: #40ff5e; }
  .stop-action { font-size: 12px; color: rgba(64, 255, 94, 0.72); margin-top: 10px; }

  .verified { flex-direction: row; }
  .ring-box { position: relative; width: 132px; height: 132px; display: flex; align-items: center; justify-content: center; }
  .ring { position: absolute; left: 0px; top: 0px; width: 132px; height: 132px; }
  .ring-count { font-family: monospace; font-size: 30px; font-weight: 500; color: #40ff5e; }
  .verified-text { display: flex; flex-direction: column; margin-left: 22px; }
  .verified-title { font-size: 24px; font-weight: 500; color: #40ff5e; }
  .verified-line { font-size: 12px; color: rgba(64, 255, 94, 0.9); margin-top: 8px; }
  .verified-next { font-size: 12px; font-weight: 500; color: #40ff5e; margin-top: 8px; }
  .tick-row.small { margin-top: 10px; }
  .tick-small { width: 5px; height: 9px; margin-right: 8px; }
  .verified-footer { font-size: 10px; color: rgba(64, 255, 94, 0.72); }

  .panel { position: absolute; left: 16px; right: 28px; top: 12px; bottom: 12px; display: flex; flex-direction: column; animation: enter 200ms cubic-bezier(0.16, 1, 0.3, 1) both; }
  .panel-title { font-size: 11px; font-weight: 500; color: rgba(64, 255, 94, 0.72); margin-bottom: 10px; }
  .plate { display: flex; flex-direction: column; }
  .prow { display: flex; flex-direction: row; align-items: center; margin-bottom: 5px; }
  .prow-id { width: 14px; font-size: 10px; color: rgba(64, 255, 94, 0.48); }
  .pw { width: 18px; height: 18px; border-radius: 9999px; border: 1px solid rgba(64, 255, 94, 0.24); margin-right: 8px; }
  .pw-done { background-color: rgba(64, 255, 94, 0.48); border-color: #40ff5e; }
  .pw-target { border-width: 2px; border-color: #40ff5e; }
  .pw-planned { border-color: rgba(64, 255, 94, 0.72); border-style: dashed; }
  .pw-control { background-color: rgba(64, 255, 94, 0.24); border-color: rgba(64, 255, 94, 0.72); }
  .pw-stop { border-width: 2px; border-style: dashed; border-color: #40ff5e; }
  .legend { display: flex; flex-direction: row; align-items: center; margin-top: 6px; }
  .legend .pw { width: 10px; height: 10px; margin-right: 4px; }
  .legend-text { font-size: 9px; color: rgba(64, 255, 94, 0.72); margin-right: 12px; }
  .log-line { display: flex; flex-direction: row; margin-bottom: 4px; }
  .log-time { font-family: monospace; font-size: 10px; color: rgba(64, 255, 94, 0.48); width: 60px; }
  .log-text { font-family: monospace; font-size: 10px; color: rgba(64, 255, 94, 0.72); flex: 1; }
  .sys { display: flex; flex-direction: row; justify-content: space-between; height: 22px; align-items: center; padding-left: 6px; padding-right: 6px; border-radius: 2px; border: 1px solid rgba(64, 255, 94, 0); }
  .sys-focus { border-color: #40ff5e; }
  .sys-label { font-size: 11px; color: rgba(64, 255, 94, 0.72); }
  .sys-focus .sys-label { color: #40ff5e; }
  .sys-value { font-family: monospace; font-size: 11px; color: #40ff5e; }
  .build { font-family: monospace; font-size: 9px; color: rgba(64, 255, 94, 0.48); margin-top: 6px; }

  .dots { position: absolute; right: 12px; top: 140px; display: flex; flex-direction: column; }
  .dot { width: 5px; height: 5px; border-radius: 9999px; border: 1px solid rgba(64, 255, 94, 0.48); margin-bottom: 6px; }
  .dot-on { background-color: #40ff5e; border-color: #40ff5e; }

  .notice { position: absolute; left: 60px; right: 60px; bottom: 44px; height: 26px; border-radius: 4px; border-width: 1px; border-style: solid; border-color: rgba(64, 255, 94, 0.72); display: flex; align-items: center; justify-content: center; animation: enter 200ms cubic-bezier(0.16, 1, 0.3, 1) both; }
  .notice-warn { border-style: dashed; border-color: #40ff5e; }
  .notice-text { font-size: 12px; font-weight: 500; color: #40ff5e; }

  .foot { position: absolute; left: 16px; right: 16px; bottom: 12px; height: 28px; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; }
  .heard { font-size: 10px; color: rgba(64, 255, 94, 0.72); margin-bottom: 2px; }
  .prompt { font-size: 12px; font-weight: 500; color: rgba(64, 255, 94, 0.72); }

  @keyframes enter { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0px); } }
  @keyframes lockin { from { opacity: 0; transform: scale(1.15); } to { opacity: 1; transform: scale(1); } }
  @keyframes slam { from { opacity: 0; transform: scale(1.6); } to { opacity: 1; transform: scale(1); } }
  @keyframes sweepx { from { transform: translateX(0px); opacity: 0.4; } 50% { opacity: 1; } to { transform: translateX(400px); opacity: 0.4; } }
  @keyframes sweep { from { transform: translateY(0px); opacity: 0.24; } 50% { opacity: 1; } to { transform: translateY(180px); opacity: 0.24; } }
  @keyframes burst { from { transform: scale(0.9); opacity: 0.9; } to { transform: scale(2.2); opacity: 0; } }
  @keyframes blink { from { opacity: 1; } to { opacity: 0.24; } }
  @keyframes shake { 0% { transform: translateX(0px); } 25% { transform: translateX(-5px); } 75% { transform: translateX(5px); } 100% { transform: translateX(0px); } }
  @keyframes travel { from { transform: translateX(0px); opacity: 1; } to { transform: translateX(3px); opacity: 0.36; } }
  @keyframes breathe { 0% { opacity: 0.48; } 50% { opacity: 1; } 100% { opacity: 0.48; } }
  @keyframes bootfill { 0% { background-color: rgba(64, 255, 94, 0); } 10% { background-color: rgba(64, 255, 94, 0.24); } 60% { background-color: rgba(64, 255, 94, 0.24); } 75% { background-color: rgba(64, 255, 94, 0); } 100% { background-color: rgba(64, 255, 94, 0); } }
</style>
