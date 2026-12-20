# Architecture

Bench Check consists of three parts that share one set of rules:

| Part | Folder | Runs on | Purpose |
| --- | --- | --- | --- |
| Shared logic | `core/` | The glasses and the laptop | Scenario data, run rules, voice parsing, presentation and view models |
| Glasses application | `glasses/` | Rokid Glasses (a Rokid AIUI application with one Ink page) | Device capabilities (microphone, camera, AI, speaker, laptop link) and the lens page |
| Laptop page | `stage/` | A browser on the laptop, served by the local server (`tools/stage-server.js`) | The big-screen capture view, the phone run record (`report.html`) and the bench tool (`bench-tool.html`) |

`tools/` holds the Node.js scripts that support these parts: the local server and relay (`stage-server.js`), the core sync (`sync-core.js`, `lens-css.js`), the glasses packager (`pack-glasses.js`), the printable labels (`make-labels.js`), the sound effects (`make-sounds.js`), the recorded voice lines (`make-voice.js` with `voice-tts.py`), the bench photograph (`make-bench.js`) and the saved bench scan (`bench-file.js`).

See [Scenario and rules](scenario-and-rules.md) for what the rules decide, [Glasses application](glasses-app.md) for the device side and [Laptop page](stage.md) for the laptop page.

## `core/` and its generated copies

Every file in `core/` is a plain ES module that imports only from `core/`. The glasses package is built from the `glasses/` folder, and the local server serves only `stage/` and `print/`, so each side needs its own copy. `tools/sync-core.js` produces them:

- `core/*.js` is copied to `glasses/lib/core/` and `stage/core/`, each file prefixed with a `// GENERATED from core/<file>` line. Both target folders are deleted and rewritten on every sync.
- The container outlines from `core/containers.js` are written to `glasses/assets/icons/c-<shape><variant>.svg` (five shapes, three variants each). Every SVG file in that folder is then copied to `stage/core/icons/`.
- The `<style>` block of `glasses/pages/run/index.ink`, scoped under `.mirror` by `tools/lens-css.js`, is written to `stage/core/lens-mirror.css`. This keeps the lens mirror on the laptop page identical to the lens.
- `node_modules/qrcode-generator/dist/qrcode.mjs` is copied to `stage/vendor/qrcode.mjs`.

Do not edit `glasses/lib/core/`, `stage/core/` or the `c-*.svg` icons by hand, because the next sync overwrites them. Edit `core/` and run `npm run sync`. The sync also runs as part of `npm test`, `npm run check` and `npm run pack`, and after the bench tool saves a scan (`POST /bench/save`).

## The controller loop

`core/controller.js` (`createController`) is the central component of the application. It owns the run state and receives its devices as injected capabilities (`caps`: `voice`, `camera`, `vision`, `speaker`, `link` and an optional `nod`), so the same code runs on the glasses, in the simulation on the laptop page and in the tests.

### Inputs

| Input | Entry point | Result |
| --- | --- | --- |
| Voice | The voice capability passes each utterance to `hear(text, source)` | `parseUtterance` (`core/intent.js`) returns an intent; `handleIntent` maps it to an action |
| Camera read | `check(source)` calls `caps.camera.read()` | A `check` action with the codes read and `ai: caps.vision.enabled()` |
| AI label read | Started by `check` when the new target's label check is `pending` | A `label` or `labelTimeout` action |
| Nod | The page's `onHeadGesture` calls `nod()` for a nod with a confidence of 0.6 or higher | A `confirm` with `via: 'nod'`, only when the `nod` switch is on, a container is targeted, no STOP is open and the practical is not verified |
| Touchpad | The page's `onKeyDown` on the main panel: `Enter` calls `tap('tap')` and `GlobalHook` calls `tap('button')` | Depends on the lens screen (see below) |
| Laptop command | `caps.link` passes each command to the page, which calls `command(cmd)` | `say`, `tap`, `nod`, `check` (with optional injected `codes`), `reset`, `benchScan` or `setting` |

`handleIntent` maps `start` to `lock`, `check` to a camera check, `benchScan` to `scanBench`, and `confirm` to `confirm` (with `via: 'voice'`, or `via: 'operator'` for a laptop `say` command). `setAside`, `finish` and `repeat` become the actions of the same name. `help` is not a rule action: it speaks `HELP_LINE` and shows a lens notice.

A tap acts on the current lens screen (`lensView(state).screen`): on `standby` it locks the run, on `ready` it checks a container (or finishes the practical when every well is done), on `target` it confirms, and on `stop` it sets the container aside.

The page also handles `Backspace`. From another panel it returns to the main panel; on the main panel it leaves the application. During a locked, unverified run, the first `Backspace` on the main panel shows `RUN IN PROGRESS · BACK AGAIN TO EXIT` instead, and only a second press within `NOTICE_MS` (2600 ms) leaves. Observed on the device in December 2026: a single tap on the touchpad acted as `Enter` (it performs what the lens asks), and a double tap acted as back.

`mockNext` (choose the mock camera's next container) is handled by the glasses page itself, and by the simulation source on the laptop page, not by the controller.

### From action to presentation

`apply(action, source)` performs the same steps for every action:

1. `reduce(state, action)` in `core/rules.js` returns the new state and an outcome (`{ code, ... }`).
2. `present(outcome, state, inputs)` in `core/present.js` returns `{ tone, sound, speak, notice, log }`.
3. The controller records `effect = { seq, outcome, presentation, source }`, plays the sound (when the `sound` switch is on) and the spoken line (when the `speech` switch is on; urgent when the tone is `stop`), sets or clears the lens notice, and sets a short flash for `confirmed`, `run-locked`, `set-aside` and `label-ok`.
4. On `run-locked`, it warms up the camera and the AI (`caps.camera.warm`, `caps.vision.warm`).
5. `emit()` builds a snapshot and passes it to `onChange` (the page renders it) and to `caps.link.publish`.

### Camera and AI label check

- `check` sets `busy = 'scan'` while the camera reads. A second check during the read is ignored, and a confirm (by voice, nod or tap) is refused with the notice `READING LABEL · WAIT`, so drops are never confirmed for the container shown before.
- If the run is not locked, is verified or has an open STOP, `check` skips the camera and applies `check` with no codes, which returns the refusal.
- When the outcome is a new `target` with label check `pending`, `startLabelCheck` calls `caps.vision.readHandwriting({ sampleId, tag, photo })`. The whole check has a budget of `STEP_BUDGET_MS` (8000 ms) from the moment `check` started; the AI receives whatever time the camera read left.
- When the budget runs out, `caps.vision.fallbackFor(tag)` returns the scripted handwriting if the AI switch is `auto`. Otherwise a `labelTimeout` action is applied, which the rules report with why `timeout`. An error from the AI produces a `labelTimeout` with why `error`. An answer that arrives after the verdict is logged and discarded.
- `scanBench` sets `busy = 'bench'`, waits `BENCH_SCAN_MS` (1800 ms) for the scan animation and then applies `benchScan` with the codes from `core/bench-scan.js`.
- `reset()` increments an epoch, so a camera read or bench scan that started before the reset is discarded.

### The lens model

`core/view.js` derives `lensView(state, { inputs })` (the screen, prompt, wells, target, STOP and verified panel, among others) and `plateView(state)` (the 96-well plate). `core/lens-model.js` (`lensModel(snapshot, ui)`) turns a snapshot plus local interface state (panel, System panel focus, settings, logs, build and zone offset) into the flat data that the Ink template binds. It adds the transient screens `benchscan`, `bench`, `scan`, `locked` and `confirmed`. The glasses call it on every render; the laptop page calls it with `panel: 'main'` to draw the lens mirror.

## The snapshot

`snapshot()` in `core/controller.js` returns:

| Key | Content |
| --- | --- |
| `at` | Controller clock, in ms |
| `state` | The full run state from `core/rules.js` |
| `inputs` | `{ voice, nod }`: the inputs the wearer can use at that moment |
| `view`, `plate` | `lensView` and `plateView` of the state |
| `busy` | `null`, `'scan'` or `'bench'` |
| `notice`, `flash`, `heard` | Short-lived lens overlays (`heard` is `null` when the `heard` switch is off) |
| `effect` | The last `{ seq, outcome, presentation, source }`; the laptop page plays the sound when `seq` changes |
| `caps` | The `{ voice, camera, vision, link }` statuses, each `{ mode, ok, detail }` |
| `switches` | `{ voice, vision }`: the current settings, read by the X and Z toggles on the laptop page |

When the glasses post a snapshot, `glasses/lib/caps/link.js` adds `logs`: the last 40 glasses log entries (`{ t, tag, text }`). The laptop page does not render them, but every client of `GET /link/stream` receives them. When the application opens, the page logs an entry with tag `page` and text `load build <id> ink <version>`, and `core/settings.js` logs the effective switches under the tag `settings`.

## The glasses, the local server and the laptop link

```
 Glasses (glasses/lib/caps/link.js)        Local server: tools/stage-server.js (:8787)    Laptop page (stage/js/sources.js)
 ----------------------------------        -------------------------------------------    ---------------------------------
 POST /link/state {snapshot} ---------->   keeps last snapshot, broadcasts  ------------> GET /link/stream (SSE)
                                            {snapshot, at} and {presence}                   createFollow -> app.js render
 GET /link/commands (SSE)   <-----------   command queue (last 100)  <------------------- POST /link/command {command}
 GET /link/poll?after=<id>  <-----------   (poll: only commands under 5 s old)
```

The local server (`tools/stage-server.js`, `startServer`):

- Command ids come from `nextCommandId` (`max(previous + 1, now)`), so they keep rising across restarts. `/link/poll` returns only commands newer than `after` and no more than `COMMAND_TTL_MS` (5000 ms) old, so a restart or reconnect does not replay old commands. The command stream pushes each new command as it arrives.
- Presence: the glasses count as present while a command stream is open, or when they posted or polled within the last 6 seconds. The server sends presence to every laptop page stream every 2 seconds and pings every event stream every 15 seconds.
- `GET /link/status` returns the presence, the stream and command counts, and the laptop's LAN URLs (`lan`, built by `lanUrls`).
- The server also serves `/stage/` and `/print/` (`/` and `/stage` redirect to `/stage/`), as well as `/bench/source.jpg` and `/bench/save`, which answer only requests made on the laptop itself (`benchRefusal`).

The glasses side (`createLink` in `glasses/lib/caps/link.js`):

- The link is active only when the build has a link URL (`LINK_URL` in `glasses/lib/config.js`, stamped by `npm run pack -- --link ...`) and the `link` switch is `on`. The glasses page makes `link` default to `on` when `LINK_URL` is set.
- `publish(snapshot)` posts after a 120 ms debounce, one request at a time, with the latest snapshot taking precedence and a 4-second timeout. A new log entry also re-posts the last snapshot while the laptop is reachable.
- Commands arrive through an `EventSource` on `/link/commands`. After a stream error, or where `EventSource` is unavailable, the link polls `/link/poll` every 1.2 seconds instead. Commands with an id at or below the last one handled are skipped.
- When the laptop becomes reachable again (the stream opens or a poll is answered), the link re-sends the current snapshot once per outage.

The laptop page (`stage/js/sources.js`):

- `createFollow` reads `/link/stream` and sends commands to `/link/command`. The link states are `waiting` (the stream is open but no live glasses are reporting), `live` and `down` (stream error). The loud room and AI offline switches are sent as settings (`voice` `mock`/`auto`, `vision` `off`/`auto`), and their on-screen state is read back from `snapshot.switches`.
- `createSim` runs the same `core/controller.js` in the browser with a scripted camera (`MOCK_TUBE_ORDER`), a simulated AI read (`LABEL_DELAY_MS`), and a simulated loud room and AI outage.
- `stage/js/app.js` follows the glasses unless the URL contains `?mode=sim`. It renders every snapshot with `lensModel` (the mirror), `stage/js/hud.js` (the readouts) and `stage/js/audio.js` (sound, off by default while following the glasses).

The glasses reach the laptop only at the URL built into the package, so both must be on the same Wi-Fi network. Observed on the device in December 2026: when the glasses slept or lost Wi-Fi, the connection dropped without being closed; the laptop page showed `WAITING FOR GLASSES` and reconnected when the glasses returned. See [Build and deploy](build-and-deploy.md) and [Troubleshooting](troubleshooting.md).
