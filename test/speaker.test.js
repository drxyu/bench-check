// test/speaker.test.js
// The glasses speaker and the stage audio play a line's recorded clip when it has one, after the effect
// played just before it, one clip at a time; any other line, or a clip that fails, is spoken live.

import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createSpeaker } from '../glasses/lib/caps/speaker.js';
import { createAudio } from '../stage/js/audio.js';
import { clipName, EFFECT_MS } from '../core/voice-lines.js';

const LINE = 'Silver nitrate. Three drops into A1.';
const STOP_LINE = "Stop. That one's for Practical 13. Put it to one side.";
const LIVE_LINE = 'Silver nitrate. Three drops into A7.';

let events;

function glassesGlobals({ sound = true, failClip = false } = {}) {
  events = [];
  if (sound) {
    globalThis.Sound = class {
      constructor(src) {
        if (failClip && src.includes('/voice/')) throw new Error('cannot open');
        this.src = src;
      }
      play() {
        events.push(['play', this.src]);
      }
      stop() {
        events.push(['stop', this.src]);
      }
      destroy() {
        events.push(['destroy', this.src]);
      }
    };
  } else delete globalThis.Sound;
  globalThis.SpeechSynthesisUtterance = class {
    constructor(text) {
      this.text = text;
    }
  };
  globalThis.speechSynthesis = {
    speak: (u, mode) => events.push(['tts', u.text, mode]),
    cancel: () => events.push(['tts-cancel']),
    getVoices: () => [],
  };
}

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 }));
afterEach(() => {
  mock.timers.reset();
  for (const k of ['Sound', 'SpeechSynthesisUtterance', 'speechSynthesis', 'window', 'Audio']) delete globalThis[k];
});

const clipSrc = (text) => `/assets/voice/${clipName(text)}.wav`;

test('glasses: a recorded line plays its clip, never the live voice', () => {
  glassesGlobals();
  const sp = createSpeaker({ log: () => {} });
  sp.say(LINE);
  assert.deepEqual(events, [['play', clipSrc(LINE)]]);
});

test('glasses: a line with no recording is spoken live, and stops a clip still playing', () => {
  glassesGlobals();
  const sp = createSpeaker({ log: () => {} });
  sp.say(LINE);
  sp.say(LIVE_LINE, true);
  assert.deepEqual(events, [['play', clipSrc(LINE)], ['stop', clipSrc(LINE)], ['tts', LIVE_LINE, 'immediate']]);
});

test('glasses: a clip waits for the effect just played, plus a short gap', () => {
  glassesGlobals();
  const sp = createSpeaker({ log: () => {} });
  sp.sound('buzz');
  sp.say(STOP_LINE, true);
  assert.deepEqual(events, [['play', '/assets/sounds/buzz.wav']]);
  mock.timers.tick(EFFECT_MS.buzz);
  assert.equal(events.length, 1, 'still waiting at the end of the buzz');
  mock.timers.tick(120);
  assert.deepEqual(events.at(-1), ['play', clipSrc(STOP_LINE)]);
});

test('glasses: a short effect after a long one does not cut the wait short', () => {
  glassesGlobals();
  const sp = createSpeaker({ log: () => {} });
  sp.sound('fanfare');
  sp.sound('tick');
  sp.say(LINE);
  mock.timers.tick(EFFECT_MS.fanfare);
  assert.ok(!events.some(([k, src]) => k === 'play' && src === clipSrc(LINE)), 'still waiting for the fanfare');
  mock.timers.tick(120);
  assert.deepEqual(events.at(-1), ['play', clipSrc(LINE)]);
});

test('glasses: a new line replaces a clip still waiting, and stops the one playing', () => {
  glassesGlobals();
  const sp = createSpeaker({ log: () => {} });
  sp.say(LINE);
  sp.sound('chime');
  sp.say(STOP_LINE, true);
  assert.deepEqual(events.slice(1), [['play', '/assets/sounds/chime.wav'], ['stop', clipSrc(LINE)]]);
  sp.say(LINE);
  mock.timers.tick(2000);
  assert.deepEqual(
    events.filter(([k, src]) => k === 'play' && src.includes('/voice/')).map(([, src]) => src),
    [clipSrc(LINE), clipSrc(LINE)],
    'the waiting stop clip was dropped for the newer line',
  );
});

test('glasses: a clip that cannot be opened is spoken live instead', () => {
  glassesGlobals({ failClip: true });
  const sp = createSpeaker({ log: () => {} });
  sp.say(STOP_LINE, true);
  assert.deepEqual(events, [['tts', STOP_LINE, 'immediate']]);
});

test('glasses: without the Sound API every line is spoken live', () => {
  glassesGlobals({ sound: false });
  const logs = [];
  const sp = createSpeaker({ log: (tag, text) => logs.push(text) });
  sp.say(LINE);
  assert.deepEqual(events, [['tts', LINE, 'enqueue']]);
  assert.ok(!logs.some((l) => l.includes('failed')), logs.join(' | '));
});

test('glasses: release drops a waiting clip and frees every player', () => {
  glassesGlobals();
  const sp = createSpeaker({ log: () => {} });
  sp.say(LINE);
  sp.sound('fanfare');
  sp.say(STOP_LINE);
  sp.release();
  mock.timers.tick(5000);
  assert.ok(!events.some(([k, src]) => k === 'play' && src === clipSrc(STOP_LINE)), 'the waiting clip never plays');
  assert.deepEqual(events.filter(([k]) => k === 'destroy').map(([, src]) => src).sort(), ['/assets/sounds/fanfare.wav', clipSrc(LINE)].sort());
});

function stageGlobals() {
  events = [];
  globalThis.window = {};
  globalThis.SpeechSynthesisUtterance = class {
    constructor(text) {
      this.text = text;
    }
  };
  globalThis.speechSynthesis = {
    speak: (u) => events.push(['tts', u.text]),
    cancel: () => events.push(['tts-cancel']),
    getVoices: () => [],
    addEventListener() {},
  };
  globalThis.window.speechSynthesis = globalThis.speechSynthesis;
  globalThis.Audio = class {
    constructor(src) {
      this.src = src;
      this.currentTime = 0;
    }
    play() {
      events.push(['play', this.src]);
      return Promise.resolve();
    }
    pause() {
      events.push(['pause', this.src]);
    }
  };
}

const stageSrc = (text) => `voice/${clipName(text)}.wav`;

test('stage: a recorded line plays the same clip after the effect, and silences the live voice', () => {
  stageGlobals();
  const a = createAudio();
  a.unlock();
  a.sound('buzz');
  a.say(STOP_LINE, true);
  assert.deepEqual(events, [['play', 'sounds/buzz.wav']]);
  mock.timers.tick(EFFECT_MS.buzz + 120);
  assert.deepEqual(events.slice(1), [['tts-cancel'], ['play', stageSrc(STOP_LINE)]]);
});

test('stage: a line with no recording is spoken live and stops the clip playing', () => {
  stageGlobals();
  const a = createAudio();
  a.unlock();
  a.say(LINE);
  a.say(LIVE_LINE);
  assert.deepEqual(events, [['tts-cancel'], ['play', stageSrc(LINE)], ['pause', stageSrc(LINE)], ['tts', LIVE_LINE]]);
});

test('stage: before the first key press, or with sound off, nothing plays; turning sound off stops a clip', () => {
  stageGlobals();
  const a = createAudio();
  a.say(LINE);
  assert.deepEqual(events, []);
  a.unlock();
  a.sound('chime');
  a.say(LINE);
  a.setEnabled(false);
  mock.timers.tick(2000);
  assert.ok(!events.some(([k, src]) => k === 'play' && src === stageSrc(LINE)), 'the waiting clip never plays');
  a.say(STOP_LINE, true);
  assert.ok(!events.some(([k, src]) => k === 'play' && src === stageSrc(STOP_LINE)));
});
