# Third-Party Notices

Bench Check is released under the MIT License (see `LICENSE`). It includes or depends on the third-party
materials listed below, which remain under their own licenses.

## Included in this repository

| Material | Location | Source | License |
| --- | --- | --- | --- |
| Streaming speech recognition pipeline, adapted | `glasses/lib/caps/asr.js` | Rokid AIUI sample `samples/realtime-voice-intelligence/lib/asr.js`, https://github.com/yodaos-project/AIUI | Apache License 2.0 (`licenses/Apache-2.0.txt`) |
| WebP decoder wrapper | `glasses/lib/webp/webp.js` | Rokid AIUI scanner sample, https://github.com/yodaos-project/AIUI | Apache License 2.0 (`licenses/Apache-2.0.txt`) |
| QR Code Generator for JavaScript, Copyright (c) 2009 Kazuhiko Arase (package `qrcode-generator`), copied by `npm run sync` | `stage/vendor/qrcode.mjs` | https://github.com/kazuhikoarase/qrcode-generator | MIT License (notice kept in the file) |
| webpjs WebP decoder, by Dominik Homberger, containing code Copyright 2011 Google Inc. | `glasses/lib/webp/vendor/webpjs/` | webpjs | WebM project software license, https://www.webmproject.org/license/software/ (see the README in that folder) |

The file `glasses/NOTICE.md` repeats these notices inside the packaged glasses app.

## Generated assets

The voice clips in `glasses/assets/voice/` and `stage/voice/` were produced by `tools/make-voice.js` with the
Kokoro text-to-speech model (Kokoro-82M, Apache License 2.0), run through the `kokoro-onnx` package (MIT License).
The model files are downloaded separately and are not part of this repository.

## Development dependencies

Installed by `npm install` and not included in this repository:

| Package | Use | License |
| --- | --- | --- |
| `@yodaos-pkg/aix-cli` | Rokid AIUI command-line tools: preview, static check and packaging | MIT |
| `bwip-js` | Barcode and QR code rendering for the printable labels | MIT |
| `qrcode-generator` | QR code generation; its browser build is copied to `stage/vendor/` | MIT |

## Trademarks

Rokid and AIUI are trademarks of their respective owners. This project is an independent work and is not affiliated with,
sponsored by or endorsed by Rokid.
