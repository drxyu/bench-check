// stage/js/audio.js
// Stage sound: the same WAV effects as the glasses, and the spoken lines as the same recorded clips
// (stage/voice), or through the browser's voices when a line has no clip.
// Browsers keep audio locked until the first key press; until then sounds are skipped and logged.

import { clipFor, createClipPlayer } from '../core/voice-lines.js';

const PREFERRED_VOICES = [/Samantha/i, /Ava/i, /Allison/i, /Google US English/i, /Microsoft Aria/i, /Microsoft Jenny/i];

export function createAudio({ log = () => {} } = {}) {
  const cache = new Map();
  let enabled = true;
  let unlocked = false;
  let voice = null;
  const tts = typeof window !== 'undefined' && 'speechSynthesis' in window;
  let current = null;

  const clips = createClipPlayer({
    now: () => Date.now(),
    schedule: (fn, ms) => setTimeout(fn, ms),
    cancel: (t) => clearTimeout(t),
    stop() {
      const a = current;
      current = null;
      if (a) a.pause();
    },
    play({ name, text }) {
      if (tts) speechSynthesis.cancel();
      let a = cache.get(name);
      if (!a) {
        a = new Audio(`voice/${name}.wav`);
        cache.set(name, a);
      }
      current = a;
      try {
        a.currentTime = 0;
        a.play().catch((err) => log('audio', `clip ${name} failed: ${err.message}`));
        log('audio', `clip ${name} "${text}"`);
      } catch (err) {
        log('audio', `clip ${name} failed: ${err.message}`);
      }
    },
  });

  function pickVoice() {
    const voices = speechSynthesis.getVoices().filter((v) => /^en(-|_)US/i.test(v.lang));
    voice = PREFERRED_VOICES.map((re) => voices.find((v) => re.test(v.name))).find(Boolean) || voices[0] || null;
    if (voice) log('audio', `voice ${voice.name}`);
  }
  if (tts) {
    pickVoice();
    speechSynthesis.addEventListener?.('voiceschanged', pickVoice);
  }

  return {
    unlock() {
      if (unlocked) return;
      unlocked = true;
      log('audio', 'unlocked by a key press');
    },
    get unlocked() {
      return unlocked;
    },
    get enabled() {
      return enabled;
    },
    setEnabled(on) {
      enabled = Boolean(on);
      if (enabled) return;
      clips.halt();
      if (tts) speechSynthesis.cancel();
    },
    sound(name) {
      if (!name) return;
      if (!enabled || !unlocked) {
        log('audio', `sound ${name} skipped (${enabled ? 'locked' : 'muted'})`);
        return;
      }
      let a = cache.get(name);
      if (!a) {
        a = new Audio(`sounds/${name}.wav`);
        cache.set(name, a);
      }
      try {
        a.currentTime = 0;
        a.play().catch((err) => log('audio', `sound ${name} failed: ${err.message}`));
        clips.effect(name);
      } catch (err) {
        log('audio', `sound ${name} failed: ${err.message}`);
      }
    },
    say(text, urgent = false) {
      if (!text) return;
      if (!enabled || !unlocked) {
        log('audio', `say "${text}" skipped (${enabled ? 'locked' : 'muted'})`);
        return;
      }
      const name = clipFor(text);
      if (name) {
        clips.say({ name, text });
        return;
      }
      clips.halt();
      if (!tts) return;
      if (urgent) speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      u.rate = 1.03;
      if (voice) u.voice = voice;
      speechSynthesis.speak(u);
      log('audio', `say "${text}"${urgent ? ' (urgent)' : ''}`);
    },
  };
}
