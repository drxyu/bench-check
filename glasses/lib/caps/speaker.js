// glasses/lib/caps/speaker.js
// Sound effects (local WAV files through Sound) and spoken alerts: a recorded clip (assets/voice) when the line
// has one, live speechSynthesis otherwise. Missing APIs are logged, never thrown.

import { clipFor, createClipPlayer } from '../core/voice-lines.js';

const SOUND_NAMES = ['tick', 'scan', 'lock', 'chime', 'buzz', 'low', 'ai', 'fanfare'];
const VOICE = 'English_radiant_girl';

export function createSpeaker({ log }) {
  const cache = {};
  const clipCache = {};
  const soundOk = typeof Sound !== 'undefined';
  const ttsOk = typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
  let voiceRejected = false;
  let current = null;
  log('speaker', `sound ${soundOk ? 'ready' : 'unavailable'}, tts ${ttsOk ? 'ready' : 'unavailable'}`);

  const clips = createClipPlayer({
    now: () => Date.now(),
    schedule: (fn, ms) => setTimeout(fn, ms),
    cancel: (t) => clearTimeout(t),
    stop() {
      const s = current;
      current = null;
      if (!s) return;
      try {
        s.stop();
      } catch (err) {
        log('speaker', `clip stop failed: ${String(err?.message || err)}`);
      }
    },
    play({ name, text, urgent }) {
      try {
        if (!clipCache[name]) clipCache[name] = new Sound(`/assets/voice/${name}.wav`);
        clipCache[name].play();
        current = clipCache[name];
        log('speaker', `clip ${name} "${text}"`);
      } catch (err) {
        log('speaker', `clip ${name} failed, speaking it live: ${String(err?.message || err)}`);
        speak(text, urgent);
      }
    },
  });

  function sound(name) {
    if (!SOUND_NAMES.includes(name)) return;
    if (!soundOk) {
      log('speaker', `sound ${name} (no Sound API)`);
      return;
    }
    try {
      if (!cache[name]) cache[name] = new Sound(`/assets/sounds/${name}.wav`);
      cache[name].play();
      clips.effect(name);
    } catch (err) {
      log('speaker', `sound ${name} failed: ${String(err?.message || err)}`);
    }
  }

  function speak(text, urgent) {
    if (!ttsOk) {
      log('speaker', `say "${text}" (no TTS)`);
      return;
    }
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      if (!voiceRejected) u.voice = VOICE;
      speechSynthesis.speak(u, urgent ? 'immediate' : 'enqueue');
      log('speaker', `say "${text}"${urgent ? ' (immediate)' : ''}`);
    } catch (err) {
      log('speaker', `say failed: ${String(err?.message || err)}`);
      if (!voiceRejected) {
        voiceRejected = true;
        speak(text, urgent);
      }
    }
  }

  function say(text, urgent = false) {
    if (!text) return;
    const name = soundOk ? clipFor(text) : null;
    if (name) {
      clips.say({ name, text, urgent });
      return;
    }
    clips.halt();
    speak(text, urgent);
  }

  return {
    sound,
    say,
    status: () => ({ mode: soundOk || ttsOk ? 'real' : 'off', ok: soundOk && ttsOk, detail: `sound ${soundOk}, tts ${ttsOk}` }),
    release() {
      clips.halt();
      for (const s of [...Object.values(cache), ...Object.values(clipCache)]) {
        try {
          s.destroy();
        } catch {
          // ignore
        }
      }
    },
  };
}
