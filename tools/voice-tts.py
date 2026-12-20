# tools/voice-tts.py
# Called by tools/make-voice.js: reads [{"name", "text"}] as JSON on stdin and writes <out>/<name>.wav (24 kHz)
# with the Kokoro voice model kept in <cache>, trimmed of the silence around it and scaled to the same peak so
# every line plays at one level.

import json
import sys

import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

cache, out, voice = sys.argv[1:4]
kokoro = Kokoro(f"{cache}/kokoro-v1.0.fp16.onnx", f"{cache}/voices-v1.0.bin")
for clip in json.load(sys.stdin):
    audio, rate = kokoro.create(clip["text"], voice=voice, speed=1.0, lang="en-us")
    peak = float(np.max(np.abs(audio))) or 1.0
    loud = np.flatnonzero(np.abs(audio) > peak * 0.02)
    if loud.size:
        audio = audio[max(0, loud[0] - int(rate * 0.03)) : loud[-1] + int(rate * 0.08)]
    sf.write(f"{out}/{clip['name']}.wav", (audio / peak * 0.89).astype("float32"), rate)
    print(f"{clip['name']} {len(audio) / rate:.2f} s", flush=True)
