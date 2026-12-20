// GENERATED from core/voice-lines.js by tools/sync-core.js. Edit core/voice-lines.js, not this copy.
// core/voice-lines.js
// The spoken lines that have a recorded clip (made by tools/make-voice.js): the demo's own lines and the likeliest
// slips, as many as fit the glasses' 2 MB app limit. Also the clip file for each, and the player that keeps clips
// from talking over each other or over the sound effect played just before. Any other line is spoken live.

export const VOICE_LINES = Object.freeze([
  "I see four containers. One's ready for Practical 12, three need a closer look.",
  'Practical 12 is set. Two reagents today, wells A1 and A2.',
  'Silver nitrate. Three drops into A1.',
  'Barium chloride. Two drops into A2.',
  "Stop. That one's for Practical 13. Put it to one side.",
  "Stop. The handwriting doesn't match the label. Put it to one side.",
  "Stop. You've already used this one, in A1.",
  "That's both wells. Say finish run when you're ready.",
  "That's both wells. Tap to finish when you're ready.",
  'Practical 12 is verified. Nice work.',
  "I can't read that one. Bring it a bit closer.",
  'I can see two labels. Hold up just one.',
  'Set that one aside first.',
  'Pick up a container and check it first.',
  'Not yet. A2 still needs its drops.',
]);

/** Length of each sound effect file in ms; a test checks them against the WAV files. */
export const EFFECT_MS = Object.freeze({ ai: 420, buzz: 660, chime: 620, fanfare: 1500, lock: 420, low: 220, scan: 160, tick: 70 });

const AFTER_EFFECT_GAP_MS = 120;

/** FNV-1a of the text, so a reworded line gets a new file name and can never play an old recording. */
export function clipName(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `v-${h.toString(16).padStart(8, '0')}`;
}

const CLIPS = new Map(VOICE_LINES.map((t) => [t, clipName(t)]));

export const clipFor = (text) => CLIPS.get(text) ?? null;

/**
 * One clip at a time: a new line stops the one playing (or waiting), and a clip waits until the effect just
 * played has finished. play({ name, text }) and stop() drive the platform's own player.
 */
export function createClipPlayer({ play, stop, now, schedule, cancel }) {
  let effectEndsAt = 0;
  let pending = null;

  function halt() {
    if (pending !== null) cancel(pending);
    pending = null;
    stop();
  }

  return {
    effect(name) {
      effectEndsAt = Math.max(effectEndsAt, now() + (EFFECT_MS[name] ?? 0));
    },
    say(clip) {
      halt();
      const left = effectEndsAt - now();
      if (left <= 0) {
        play(clip);
        return;
      }
      pending = schedule(() => {
        pending = null;
        play(clip);
      }, left + AFTER_EFFECT_GAP_MS);
    },
    halt,
  };
}
