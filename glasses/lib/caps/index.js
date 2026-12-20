// glasses/lib/caps/index.js
// Builds every device capability for the lens page from the current settings.

import { createCamera } from './camera.js';
import { createVoice } from './voice.js';
import { createSpeaker } from './speaker.js';
import { createVision } from './vision.js';
import { createLink } from './link.js';
import { recentLogs, onLog } from '../log.js';

export function createCaps({ settings, log, linkUrl, onUtterance, onCommand, onVoiceChange }) {
  const camera = createCamera({ settings, log });
  const speaker = createSpeaker({ log });
  const vision = createVision({ settings, log, camera });
  const voice = createVoice({ settings, log, onUtterance: (text, source) => onUtterance(text, source), onChange: onVoiceChange });
  const link = createLink({ settings, log, url: linkUrl, onCommand: (cmd) => onCommand(cmd), logs: recentLogs, onLog });
  return { camera, speaker, vision, voice, link };
}
