# Glasses application

The glasses application in `glasses/` is a Rokid AIUI application made of one Ink page and a set of device capabilities ("caps"). The run rules, the lens model and the scenario are shared code in `core/`; `npm run sync` copies them into `glasses/lib/core/`. Do not edit that copy. [Architecture](architecture.md) describes how the glasses application, the laptop page and `core/` fit together, and [Build and deploy](build-and-deploy.md) describes how a build reaches the glasses.

## Files

| File | Role |
| --- | --- |
| `glasses/app.json` | `agentName` "Bench Check", `agentDesc` (a hands-free reagent check for a chemistry practical), the page list (`pages/run/index`) and the permissions `CAMERA`, `RECORD_AUDIO` and `INTERNET` |
| `glasses/app.js` | Application entry with an empty `globalData`; all state lives in the run page |
| `glasses/AGENTS.md` | Agent description for the chemistry practical: when to open the application, and the commands "bench scan", "check", "done", "set aside" and "finish run" |
| `glasses/NOTICE.md` | Third-party notices packaged with the application (the full list is in `THIRD_PARTY_NOTICES.md` at the repository root) |
| `glasses/pages/run/index.ink` | The only page: lifecycle hooks, input handling, template and CSS |
| `glasses/lib/config.js` | Build-time values, rewritten in the packed copy |
| `glasses/lib/log.js` | Debug log |
| `glasses/lib/caps/` | Camera, AI label check, voice, speech recognition, speaker and laptop link |
| `glasses/lib/core/` | Generated copy of `core/` |
| `glasses/lib/webp/` | Rokid sample wrapper and the webpjs library (see `glasses/NOTICE.md`); neither the page nor the caps import it |
| `glasses/assets/` | `sounds/*.wav` (written by `npm run sounds`), the voice clips `voice/v-<hash>.wav` (`npm run voice`) and `icons/`, where `npm run sync` writes the container outlines `c-*.svg` |

## lib/config.js

| Export | Source value | Packed value |
| --- | --- | --- |
| `BUILD` | `'dev'` | `MMDD-HHMM` from the laptop clock, or the value of `--build <id>` |
| `LINK_URL` | `''` | The `--link` origin, for example `http://192.168.1.20:8787`, or `''` |
| `TZ_OFFSET_MIN` | `null` | The laptop's `getTimezoneOffset()`, so that times on the lens match the laptop page |

The source file is never changed. `tools/pack-glasses.js` writes the stamped version to `dist/build/glasses/lib/config.js`.

## lib/log.js

`log(tag, ...parts)` keeps a ring buffer of the last 80 entries `{ t, tag, text }`, prints `[bench] <tag>: <text>` to the console and calls every `onLog` listener. `recentLogs(n)` returns the last `n` entries. The LOG panel shows the last 9 entries, each cut to 58 characters. The laptop link sends the last 40 entries with every snapshot; this is how glasses log lines reach the laptop. In this documentation a log line is written `tag | text`, for example `page | load build 1220-1529 ink ?`.

## The run page

`pages/run/index.ink` builds everything in `onLoad` and renders the lens from controller snapshots.

| Hook | Behavior | Log lines |
| --- | --- | --- |
| `onLoad` | Creates the settings (`createSettings` with `deviceStorage(wx)`), the caps and the controller; restarts voice when the `voice` switch changes and re-syncs the link when `link` changes; starts head tracking; starts the link and the voice listener | `page \| load build <BUILD> ink <version>`, then `settings \| {...}` with the effective switches |
| `startNod` | Calls `enableWorldAwareness({ mode: 'normal' })`; the lens offers nod only after that call resolves | `page \| world awareness on (nod)`, `page \| world awareness failed: ...` or `page \| enableWorldAwareness unavailable: nod off` |
| `onReady` | Emits a snapshot | `page \| ready` |
| `onShow` | Calls `camera.resume()` and `voice.ensure({ gesture: false })`, and hides the status bar | `page \| show` |
| `onHide` | Calls `voice.stop()` and `camera.suspend()` | `page \| hide: mic and camera paused` |
| `onUnload` | Stops voice and releases the camera, the vision session, the link and the speaker | `page \| unload` |

Rendering: the controller calls `queueRender(snap)`; one `setTimeout(0)` later, `render()` passes the snapshot through `lensModel(snap, ui)` (`core/lens-model.js`) and calls `setData`. The verified screen draws a 900 ms canvas ring that counts up the wells. The panels cycle in the order `main`, `plate`, `log`, `system` (`PANELS`).

The run state exists only in the controller inside the page. Nothing about the run is stored, so a page that is unloaded and opened again starts at standby. The switches are stored (see [Settings switches](#settings-switches)).

## Input

| Event | Effect |
| --- | --- |
| `Enter` | Ignored for 1 s after load (`LOAD_GUARD_MS`). Otherwise calls `voice.ensure()`, then: on the main panel, `controller.tap('tap')`; on the System panel, activates the focused row; on any other panel, returns to the main panel |
| `GlobalHook` | Calls `voice.ensure()`, then: on the main panel, `controller.tap('button')`; on any other panel, returns to the main panel |
| `ArrowDown` / `ArrowUp` | Next or previous panel. On the System panel they move the row focus, and past the first or last row they change panel |
| `Backspace` | On a side panel: returns to the main panel. On the main panel during a locked, unverified run: the first press shows `RUN IN PROGRESS · BACK AGAIN TO EXIT` and is consumed; a second press within 2.6 s (`NOTICE_MS`) is not intercepted, so the system's back action leaves the application. On standby or after verification: not intercepted |
| `onKeyUp` | Calls `preventDefault()` for every key that was handled on key-down |
| `onVoiceWakeup` | Calls `preventDefault()`, then `voice.ensure()` |
| `onHeadGesture` | Logs `nod \| <gesture> <confidence>`; a `nod` with a confidence of 0.6 or more (a missing confidence counts as 1) calls `controller.nod()` |

The page handles the `Enter` and `Backspace` keys and the `GlobalHook` key code. Observed on the device in December 2026: a single tap on the touchpad acted as Enter (it performs what the lens asks), and a double tap acted as back.

What a tap does depends on the lens screen (`controller.tap` in `core/controller.js`):

| Screen | Tap |
| --- | --- |
| Standby | Starts the run |
| Ready | Checks the container in hand; once every well is done, finishes the run |
| Target | Confirms the well (done). While the AI label check runs, it shows `CHECKING LABEL · WAIT`; while a camera read is in progress, it shows `READING LABEL · WAIT` |
| STOP | Sets the container aside |
| Verified | Nothing |

A nod confirms only on the target screen and only with the `nod` switch on. The voice commands are defined in `core/intent.js`; see [Scenario and rules](scenario-and-rules.md).

## Capabilities

`createCaps()` in `lib/caps/index.js` builds `camera`, `speaker`, `vision`, `voice` and `link` from the current settings, and the page adds `caps.nod`. Each cap reports `status()` as `{ mode, ok, detail }`. The lens chips MIC, CAM and AI, and LINK when the link is not off, show this status: a solid outline when real and working, a dashed outline for mock or idle, and a dim outline when off or down.

### camera.js

- Real mode: `BarcodeDetector({ formats: ['qr_code'] })` runs on frames from `getUserMedia` (`facingMode: 'environment'`, 1280x720), grabbed with `ImageCapture.grabFrame()`. Opening the camera times out after 4 s (`OPEN_TIMEOUT_MS`).
- `read()` examines frame after frame until it finds a code or 5 s pass (`READ_TIMEOUT_MS`). A new look starts only if the duration of the previous look still fits before the deadline, and the whole read is also capped at 5 s.
- A miss returns `{ codes: [] }` and leaves the camera on. A failure (an error or a time-out) logs `camera | real read failed: <detail>`, closes the camera, sets the status to mode `real` with `ok` false, and throws; the controller treats it as no read. A failure is never replaced by a scripted container.
- `warm()` opens the camera when the run locks, so that the first check does not spend its budget opening it. `photo(mode)` takes a still image (`takePhoto`, quality `high`) for the AI label check, capped at 5 s.
- Hiding: `suspend()` closes the camera at once if it is idle, otherwise after the read or photo in progress ends or times out. A camera that finishes opening after the application was hidden, with nothing waiting for it, is closed at once. `resume()` clears the flag, and the next read reopens the camera.
- Mock mode: `createMockTubes` returns the containers in `MOCK_TUBE_ORDER` from `core/script.js` (T1, T3, T4, T1, T2) after 700 ms. `setNext(tag)` forces the next container (the laptop's `mockNext` command and the System panel's MOCK NEXT row). A real read of the container that the script expects next advances the script; a read that began before a run reset does not.
- Log lines: `camera | barcode formats [...]`, `camera | stream {...}`, `camera | look <n>: grab <ms> ms, read <ms> ms, <k> code(s)`, `camera | no code in <n> looks over <ms> ms`, `camera | photo telephoto <type> <bytes> bytes in <ms> ms`, `camera | warm-up: camera open for the first check`, `camera | app hidden: off`, `mock | camera returns S-101|T1`.

### vision.js (AI label check)

- Asks the `LanguageModel` API to read only the handwriting and to answer `{"handwritten": "<text>"}`, or `{"handwritten": null}` when there is no handwriting or it cannot be read with certainty. `parseHandwritingAnswer` extracts the value. The rules compare it with the barcode: the AI can stop a container but can never approve one.
- Real read: checks `LanguageModel.availability()` once, and again after a failure (`vision | model availability <x>`); takes a `telephoto` photo; shrinks it to 1024 px on the long side (JPEG, quality 0.82); and prompts a session. A session is created ahead of time when the run locks and after every read. Log line: `vision | answer in <ms> ms (session made ahead|session <ms> ms, total <ms> ms): <answer>`.
- Budget: `STEP_BUDGET_MS` (8 s, `core/controller.js`) runs from the start of the check, and the AI label check receives whatever the camera read left of it. A late answer is dropped (`vision | late result for <id> dropped`).

| `vision` switch | Behavior |
| --- | --- |
| `auto` | Real read. On an error, or when no answer arrives within the budget, the scripted handwriting for that container (`TUBES[].handwriting`) is used |
| `real` | Real read. On an error or a time-out the label check is skipped: the lens shows `LABEL NOT CHECKED` and the barcode decides |
| `mock` | Scripted handwriting after 1.3 s (`SCRIPTED_READ_MS`) |
| `off` | No label check; the lens goes straight to the well |

### voice.js

- The application is always listening. It tries Rokid's streaming recognizer first (`asr.js`: wearer microphone, VAD, phrase boosting), then the Web `SpeechRecognition` API (en-US, continuous). If neither works, it gives up and the lens prompts switch to tap wording.
- After a session ends, the recognizer restarts after 600 ms multiplied by the failure count. It retries up to four times and gives up on the fifth consecutive failure. A session that heard something, or that stayed up for 5 s, resets the count. A recognizer that does not start within 8 s is dropped and retried. After a give-up that followed a tap, `voice.ensure()` does not retry for 30 s; changing the `voice` switch always restarts the recognizer.
- Only the current recognizer is heard. Recognized text goes to `controller.hear()`; text that is not a command is logged as `heard | "<text>" -> ignored`.
- `auto` and `real` behave the same way while listening. After a give-up, the System panel shows `MOCK FALLBACK` for `auto` and `DOWN` for `real`. `mock` starts no recognizer: only taps, nods and laptop commands work.
- Log lines: `voice | real listening streaming`, `voice | real not listening restarting: stream ended`, `voice | interim "<text>"`, `voice | stream error <key> <message>`, `voice | ... gave up: <reason>`.

### asr.js

Adapted from Rokid's AIUI sample (see `glasses/NOTICE.md`). The microphone is opened through `getUserMedia` at 16 kHz mono, with looser constraints tried in turn on `OverconstrainedError`. `MediaRecorder` encodes Ogg/Opus in 250 ms slices into a `SpeechRecognitionSession` (en-US; VAD with about 800 ms of silence where the host allows the value to be set; `BOOST_PHRASES` at boost 5 and the `VOICE_CONTEXT` hint where supported). Each new final VAD segment is one utterance. The start, stop and final-result time-outs are 15 s, and more than 128,000 bytes of unsent audio fails the session. Errors go to `console.error('[bench] asr error ...')` (console only) and to `voice | stream error ...`.

### speaker.js

- Effects: `tick`, `scan`, `lock`, `chime`, `buzz`, `low`, `ai` and `fanfare`, played from `/assets/sounds/<name>.wav` through `Sound`.
- Spoken lines: a recorded clip `/assets/voice/<clip>.wav` when `core/voice-lines.js` lists the line, otherwise `speechSynthesis` (en-US, voice `English_radiant_girl`, retried without the voice if it is refused). Live speech plays STOP lines with `immediate` and other lines with `enqueue`. Only one clip plays at a time: a new clip stops the clip playing or waiting, and a clip waits until the effect played just before it has finished.
- Missing APIs are logged, never thrown: `speaker | sound ready|unavailable, tts ready|unavailable`, `speaker | clip <name> "<text>"`, `speaker | say "<text>"`. The controller, not the speaker, checks the `sound` and `speech` switches.

### link.js

- Enabled only when the build has a `LINK_URL` and the `link` switch is on. A build without a `LINK_URL` reports the status detail `no link URL in this build`.
- Posts `{ from: 'glasses', snapshot }` to `<LINK_URL>/link/state` (120 ms debounce, 4 s time-out). The snapshot carries `logs` (the last 40 lines) and `switches` (`voice`, `vision`). While the laptop is reachable, each new log line triggers another post.
- Commands arrive on the `EventSource` `/link/commands`; if that stream fails, the link polls `/link/poll?after=<id>` every 1.2 s. Command ids only increase, so each command is handled once. When the laptop becomes reachable again, the current screen is sent again.
- Commands: `say`, `tap`, `nod`, `check` (with optional `codes` that replace the camera read), `reset`, `benchScan`, `setting` (`key`, `value`) and `mockNext` (`tag`, handled by the page).
- Log lines: one line on each status change (`link | real ok live`, `link | real down <detail>`), `link | re-sending the current screen (<reason>)` and `link | bad command: <error>`.

## Settings switches

The switches are defined in `SETTING_ITEMS` in `core/settings.js`; the first option of each is its base default.

| Key | Label | Options |
| --- | --- | --- |
| `voice` | VOICE | `auto`, `real`, `mock` |
| `camera` | CAMERA | `real`, `mock` |
| `vision` | AI LABEL CHECK | `auto`, `real`, `mock`, `off` |
| `nod` | NOD TO CONFIRM | `on`, `off` |
| `sound` | SOUND EFFECTS | `on`, `off` |
| `speech` | SPOKEN ALERTS | `on`, `off` |
| `heard` | SHOW WHAT I HEARD | `on`, `off` |
| `link` | LAPTOP LINK | `off`, `on` |

- Build defaults: the page passes `defaults` to `createSettings` in `pages/run/index.ink`. It currently sets only `link`: `on` when the build has a `LINK_URL`, otherwise `off`. To change another default for a build, add its key there.
- Storage: `wx` storage under the key `bench-check-settings-v2`. Only switches that differ from the build defaults are stored, so a new build default reaches every switch that has not been changed. Invalid stored values are ignored.
- Changes: activating a System panel row cycles its switch. The laptop's X key (`vision` `off`/`auto`) and Z key (`voice` `mock`/`auto`) send `setting` commands. Both kinds of change are stored, and each logs `settings | <key> = <value>`.
- The System panel also has MOCK NEXT (cycles the mock camera's next container) and RESET RUN (two taps), and shows `BUILD <id> · INK <version>`. Observed on the device in December 2026: the System panel was not usable by the wearer in practice. Set build defaults instead.
