# Testing

All tests use the Node.js built-in test runner (`node:test` with `node:assert/strict`). No test framework, browser or glasses are required. `package.json` requires Node.js 20 or later, but `npm test` passes quoted glob patterns that `node --test` expands itself only from Node.js 21 onwards; the project is developed on Node.js 24.

## Running the tests

| Command | Effect |
| --- | --- |
| `npm test` | Runs `node tools/sync-core.js && node --test "core/test/*.test.js" "test/*.test.js"`. |
| `npm run sync` | Runs the synchronisation step alone. |
| `node --test test/link.test.js` | Runs one file. Run `npm run sync` first if `core/` has changed. |
| `node --test --test-name-pattern="bench scan" "test/*.test.js"` | Runs the tests whose names match the pattern. |
| `npm run check` | Synchronises, then runs the Rokid static check on the application folder (`npx aix check ./glasses`). |

The suite contains 307 tests: 109 in `core/test/` and 198 in `test/`.

`npm test` synchronises first because many tests import the generated copies of `core/`. The glasses capabilities (`glasses/lib/caps/*`) import `../core`, which is the generated `glasses/lib/core`, and the laptop page modules (`stage/js/*`) import `../core`, which is the generated `stage/core`. In addition, `test/stage-hud.test.js` imports `stage/core/script.js` and `test/camera-hide.test.js` imports `glasses/lib/core/controller.js` directly. Without the synchronisation, these tests would exercise the previous version of `core/`. The synchronisation also rewrites the lens icons in `glasses/assets/icons` and `stage/core/icons`, which `test/containers.test.js` compares with the drawings in `core/containers.js`.

`npm test` can run while the local server is running. Tests that need a server start their own with `startServer({ port: 0, ... })` and write to a temporary folder; they never use port 8787 or the real `core/bench-scan.js`.

## Test locations

- `core/test/` tests the shared core in isolation (rules, speech parsing, codes, view models, the report link, the bench scan and the demonstration script). These tests import `core/` directly.
- `test/` tests everything around the core: the glasses capabilities, the controller loop against fakes, the laptop page modules, the tools and the asset files.

## Coverage by file

| File | Covers |
| --- | --- |
| `core/test/rules.test.js` | Every outcome of the run reducer: lock; check (wrong practical, no record, already used, stray code, no read, two codes); label reads (match, conflict, unreadable, stale, timeout); confirm; set aside; finish; and the list of outcome codes. |
| `core/test/intent.test.js` | Speech variants per command, sound-alike matching, trailing words, wells said with "done", chatter that must stay ignored, and the recogniser hint list. |
| `core/test/codes.test.js` | Barcode payloads: plain identifiers, `ID\|tag`, whitespace, case, malformed values, and `readCodes()` for none, one, repeated and two different codes. |
| `core/test/view.test.js` | Lens and plate view models per screen, STOP wording per reason, and the sound, speech and log line of every outcome; nothing spoken parses as a command. |
| `core/test/report.test.js` | The run-record encoding round-trips, stays short enough for a QR code, refuses malformed input and carries a valid time-zone offset. |
| `core/test/bench.test.js` | Bench scan verdicts per container, the same identifier on two containers, refusals (container in hand, STOP, verified), the spoken line and the verdict wording. |
| `core/test/demo-script.test.js` | Script lines parse, seeded times run forward, the scripted container order is kept, the autopilot show lasts 210 to 270 s, and every beat has a presenter action. |
| `test/glasses-controller.test.js` | `createController()` with fake capabilities: the tap, voice and nod paths; the AI check with match, conflict, timeout, error and fallback; the 8 s check budget; busy and reset races; the bench scan; and operator commands. |
| `test/lens-model.test.js` | Which lens screen is shown, the chips, the AI badge, notices, the heard line, the side panels and the bench rack layout. |
| `test/containers.test.js` | Container outlines per tag, the lens icon files, the image branches of the lens page, which container each well shows, the lens mirror and the container label sheet. |
| `test/camera-hide.test.js` | Camera lifetime: hiding during a read, warm-up, the 5 s QR read that keeps looking, and failures reported as failures, never as a scripted container. |
| `test/mock-tubes.test.js` | The scripted container queue stays in step with forced, scripted and real reads, in order only, across resets, on the glasses and in the simulation. |
| `test/vision-speed.test.js` | The AI read checks for the model once, prepares the next session in advance and recovers from a failed session. |
| `test/vision-status.test.js` | The AI status before first use and when switched off; the fallback answer is given only while the AI is set to `auto`. |
| `test/voice-engine.test.js` | One recogniser at a time, results only from the current one, bounded retries and the listening state. |
| `test/voice.test.js` | After both speech engines fail, a button press does not retry within the cooldown. |
| `test/asr-context.test.js` | The streaming recogniser receives the command list first when the device supports it; a refused hint does not stop listening. |
| `test/speaker.test.js` | Glasses speaker and laptop page audio: a recorded clip when one exists, after the preceding effect, one at a time; otherwise live speech. |
| `test/voice-clips.test.js` | One 16 kHz mono clip per line in both folders, effect lengths that match the files, no recorded line that parses as a command, and a clip for every line the demonstration speaks. |
| `test/link.test.js` | The glasses link re-sends the screen after an outage, stops polling cleanly, hands commands over once and in order, and carries log entries. |
| `test/relay.test.js` | Relay command identifiers rise across restarts; polls receive only commands less than 5 s old (tested through a real server). |
| `test/follow-source.test.js` | The follow page shows the X and Z switches that the glasses report; the autopilot switches both back. |
| `test/stage-hud.test.js` | The Space stepper (order, waiting during reads, reset) and the HUD readouts, driven through the real simulation. |
| `test/run-of-show.test.js` | The autopilot plays the whole script on the simulation to a verified practical with three containers stopped. |
| `test/report-link.test.js` | The run-record QR link: an unusable base falls back to the page itself, and the link carries the time-zone offset. |
| `test/bench-file.test.js` | A bench save is checked and rebuilt from what the tool sent, the written module reads back unchanged, and only this laptop can save or read the raw photograph (tested through a real server). |
| `test/bench-view.test.js` | Which side to refresh when the glasses and the laptop page hold different bench scans. |
| `test/settings.test.js` | Switch defaults per build, storage of changed switches only, precedence of stored values, and the old storage key being ignored. |
| `test/pack.test.js` | The link URL check and warning, and the stamped `lib/config.js`. |
| `test/lens-css.test.js` | Scoping of the lens CSS for the mirror, on samples and on the real lens page. |
| `test/favicon.test.js` | Every page in `stage/` and `print/` links the icon, and every linked icon file exists. |

## Test patterns

- **Fake device capabilities.** `core/controller.js` receives its devices as `caps` (`camera`, `vision`, `speaker`, `voice`, `link` and, optionally, `nod`). `test/glasses-controller.test.js` builds them in `setup()`: the camera returns queued reads or errors, the AI returns a deferred promise that the test resolves later, the speaker records sounds and lines, and the link counts publications.
- **Fake timers for the controller.** `fakeTimers()` provides `setTimeout`, `clearTimeout` and `advance(ms)`, which runs due timers in time order. Its `clearTimeout(null)` throws, as on the glasses runtime; production code therefore clears timers through `clearTimer()` in `core/timers.js`.
- **`mock.timers` from `node:test`.** Simulation tests call `mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })`, advance with `mock.timers.tick(100)` followed by a `setImmediate` flush so that promises settle between ticks, and reset the timers after each test. The camera, link, voice-engine and queue tests enable mock timers per test with the APIs they need.
- **Deferred promises** hold a device call open (a camera frame or an AI answer) to test what happens while it is in progress: a reset, a hide or a second check.
- **Global stubs for device and browser APIs** are saved and restored per test: `BarcodeDetector`, `ImageCapture`, `navigator`, `EventSource`, `fetch`, `SpeechRecognition`, `MediaRecorder`, `LanguageModel`, `Audio`, `Sound`, `speechSynthesis` and `SpeechSynthesisUtterance`.
- **The real simulation.** Laptop page tests drive `createSim()` from `stage/js/sources.js`, which runs the real controller with scripted devices, so the stepper, the HUD and the autopilot are tested against real outcomes.
- **Real files.** Asset tests read the actual WAV, SVG and HTML files, so a missing clip or icon fails the suite.

## Before packing a build

1. Run `npm test` and confirm that every test passes.
2. If a line in `core/voice-lines.js` was reworded or added, run `npm run voice`; otherwise `test/voice-clips.test.js` fails.
3. If an effect in `tools/make-sounds.js` was changed, run `npm run sounds` and update `EFFECT_MS` in `core/voice-lines.js`.
4. If the containers or the scenario changed, run `npm run labels` to regenerate the printable labels. The tests check the generator, not the files in `print/`.
5. If a new bench scan was saved, repack so that the glasses hold the same scan.
6. Run `npm run pack -- --link http://<laptop LAN address>:8787`. The packager synchronises, runs `aix check` on the build copy and fails if the package exceeds 2 MiB. Read any `WARNING link host ... is not an address of this laptop` line.
7. Optionally, with the local server running, open http://localhost:8787/stage/?mode=sim and press Space through the run. The simulation runs the same controller as the glasses.

Upload and installation are described in [Build and deploy](build-and-deploy.md).
