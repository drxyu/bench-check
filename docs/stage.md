# The laptop page and the local server

The laptop runs one Node.js server, the local server (`tools/stage-server.js`). It serves the laptop page, the phone run record, the bench tool and the printable labels, and it relays snapshots and commands between the glasses application and the laptop page. All data shown is fictitious. For the glasses side, see [Glasses application](glasses-app.md); for the data flow, see [Architecture](architecture.md).

## Local server

Start the server with `npm run stage` (equivalent to `node tools/stage-server.js [--port 8787]`). The port is taken from `--port`, then from the `PORT` environment variable, and defaults to 8787. The server listens on `0.0.0.0` and prints lines such as the following (times are in UTC):

```
[stage-server] 15:20:01 ready: stage http://localhost:8787/stage/
[stage-server] 15:20:01 lan: http://192.168.1.20:8787/stage/  (glasses link URL: http://192.168.1.20:8787)
```

The server prints one `lan:` line for each non-internal IPv4 address (`lanUrls()`), with link-local `169.254.*` addresses last. The glasses link URL is the value to pass to `npm run pack -- --link ...` (see [Build and deploy](build-and-deploy.md)).

| Path | Method | Purpose |
| --- | --- | --- |
| `/`, `/stage` | GET | Redirects (302) to `/stage/`. |
| `/stage/...` | GET | Serves files from `stage/`; a path ending in `/` serves its `index.html`. |
| `/print/...` | GET | Serves files from `print/` (`labels.html`, `container-labels.html`). |
| `/link/state` | POST | The glasses post `{ snapshot }`. The server keeps the latest snapshot and pushes it to every open `/link/stream`. |
| `/link/stream` | GET (SSE) | The laptop page receives `{ presence }` and `{ snapshot, at }` messages. On connection it receives the current presence and the latest snapshot. |
| `/link/command` | POST | The laptop page posts `{ command: { type, ... } }`. The server numbers the command and pushes it to every `/link/commands` stream. |
| `/link/commands` | GET (SSE) | The glasses receive operator commands as they are sent. |
| `/link/poll?after=<id>` | GET | Fallback for the glasses when SSE fails: returns the commands after `<id>` that are at most 5 s old. |
| `/link/status` | GET | Returns JSON with `glasses`, `lastSeenMs`, `stages`, `commandStreams`, `commands` and `lan`. |
| `/bench/source.jpg` | GET | Serves the raw bench photograph (`bench/source.jpg`) to the bench tool only. |
| `/bench/save` | POST | Saves a prepared bench scan sent by the bench tool. |

Behaviour relevant to debugging:

- Static files are served with `cache-control: no-store`. A path that escapes its folder returns 403 (`staticFile()`).
- `/link/*` responses carry `access-control-allow-origin: *`, and any `OPTIONS` request receives 204. Link request bodies are limited to 512 KiB; a bench save has a larger limit, sized for a 6 MiB photograph.
- Command identifiers come from `nextCommandId(prev, now)`, which returns `max(prev + 1, now)`, so a restarted server continues numbering above identifiers the glasses have already seen. The server keeps the last 100 commands. `freshCommands()` gives a poll only commands younger than `COMMAND_TTL_MS` (5 s), and a new SSE connection receives no earlier commands. A command sent while the glasses are not connected is therefore lost after 5 s.
- Presence: the glasses count as present while a `/link/commands` stream is open, or for 6 s after they last posted or polled. The server sends presence to every `/link/stream` every 2 s and whenever a command stream opens or closes. SSE streams receive a `: ping` comment every 15 s and `retry: 1500`.
- Each snapshot carries the recent glasses log as `snapshot.logs` (the last 40 entries, each `{ t, tag, text }`). The laptop page does not display these entries. To read them from the stream, for example to see which build the glasses opened, run `curl -sN http://localhost:8787/link/stream | grep -o 'load build [^"]*'`.
- The bench routes answer only this laptop (`benchRefusal()`). The socket must be loopback; the `Host` header must be `localhost`, `127.0.0.1` or `[::1]` on the server's port; an `Origin` header, if present, must satisfy the same rule; and a save must be sent as `application/json`. Otherwise the raw photograph returns 404 and a save returns 403.

## Laptop page (`stage/index.html`)

The laptop page is a 1920 x 1080 canvas scaled to the window, with the lens mirror in the centre and readouts around it. `stage/js/app.js` connects the parts.

### Sources (`stage/js/sources.js`)

| Source | Selected by | Behaviour |
| --- | --- | --- |
| `follow` | Any URL without `?mode=sim` | `createFollow()` opens `/link/stream`, draws each snapshot from the glasses and posts operator keys as commands to `/link/command`. |
| `sim` | `?mode=sim` | `createSim()` runs `core/controller.js` in the browser with a scripted camera (700 ms per read, containers in `MOCK_TUBE_ORDER` order T1 T3 T4 T1 T2 unless a key forces one), a simulated AI read (1.4 s, returning the scripted handwriting from `TUBES`), a simulated microphone, a silent speaker and no link. |

The follow page shows its mode in the HUD and at the start of the tab title: `WAITING FOR GLASSES` (no snapshot yet, or the glasses have dropped), `LIVE FROM GLASSES`, `LINK DOWN` (the page has lost the local server) or `AUTOPILOT · GLASSES`. Until the first snapshot arrives, the page draws an empty run with every capability off; it becomes live only once a snapshot arrives. Observed on the device in December 2026: when the glasses slept or lost Wi-Fi, the link dropped without a close; the laptop page showed `WAITING FOR GLASSES` and reconnected when the glasses returned. Space and G never switch a follow page to the simulation; the simulation has its own address, http://localhost:8787/stage/?mode=sim.

### URL options

| Option | Effect |
| --- | --- |
| `?mode=sim` | Runs the simulation instead of following the glasses. |
| `?seed=1` | Uses a seeded clock that starts at 10:40:00 on the demonstration day (`seedTime()` in `core/script.js`). |
| `?title=1` | Opens on the title card. |
| `?report=<http(s) URL of report.html>` | Sets the base of the run-record QR code. A value that is not an http(s) address is ignored and a toast is shown. |

### Keys

Keys pressed with Cmd, Ctrl or Alt, and repeated keys, are ignored. The first key or pointer press also unlocks browser audio. In follow mode every command goes to the glasses through the local server; in simulation mode it goes to the controller running in the browser.

| Key | Action |
| --- | --- |
| B, L, C, S, F, H | Says "bench scan", "start run", "check", "set aside", "finish run" or "help" as the operator; the lens shows `OPERATOR "..."`. |
| D | Says "`<well>` done", using the well of the container in hand, or A1 if there is none. |
| 1-4 | Sends `mockNext` for container 1-4, then `check`. On glasses with the camera set to real, the camera still reads; only the scripted queue changes. |
| Shift+1-4 | Sends `check` with that container's code (`TUBES[n-1].code`) in place of a camera read. The AI label check still runs. |
| N / M | Sends `check` with no code (NO READ) or with two codes (TWO LABELS). |
| Y / Enter | Nod / tap. |
| Space | Simulation only: performs the next step of the demonstration run (see below). On a follow page it has no effect; when the glasses are not live, it shows the toast `WAITING FOR GLASSES`. |
| R | Stops the autopilot, returns the stepper to step 1, hides the verified card and sends `reset`, which also resets the glasses. |
| X | Toggles AI offline. Simulation: the simulated AI read fails. Follow: sends the setting `vision` as `off`, or back to `auto`. |
| Z | Toggles loud room. Simulation: the simulated microphone stops listening. Follow: sends the setting `voice` as `mock`, or back to `auto`. |
| A | Starts or stops the autopilot. |
| K | Turns the seeded clock (10:40) on or off. |
| T / Q | Shows the title card / the verified card with the run-record QR code. Q requires a verified practical; otherwise it shows `FINISH THE PRACTICAL FIRST`. |
| V | Turns laptop sound on or off. |
| G | Follow page: ignored, with a toast. Simulation page: switches between the simulation and following the glasses. |
| O / Esc | Opens the operator panel listing every key / closes the cards and the panel. |

On a follow page, X and Z change the switches stored on the glasses. They persist after the glasses application closes, until the key is pressed again. The laptop page shows their state from `snapshot.switches`, so a reload does not lose it.

### Space: the demonstration run (`stage/js/stepper.js`)

Space steps through `PLAYBOOK` from `core/script.js` plus a final QR step, 14 presses in total: bench scan, start run, check 1, done, check 3, set aside, check 4, set aside, check 1, set aside, check 2, nod, finish run and record QR. A check step forces that container and then says "check" (`sendStep()`). A press made while a container or its label is still being read waits and runs once the read ends; at most one press waits. The tab title shows the next press (for example `SPACE 3/14: pick up 1, say "check"`) or `RUN DONE, R RESETS`.

### Autopilot (`stage/js/autopilot.js`)

A plays `DEMO_BEATS` (23 beats, about 4 minutes): the video script with captions, including the loud-room and AI-offline beats. The autopilot first sends both switches back to normal and a `reset`, and before each action it waits, for up to 10 s, while the source is still reading. Stopping the autopilot sends both switches back to normal; a complete pass ends with both switches already restored by the script's own beats. The autopilot drives whichever source is active, including the glasses.

### Sound (`stage/js/audio.js`)

The laptop page plays the same effects as the glasses (`stage/sounds/*.wav`) and the same recorded voice clips (`stage/voice/<clipName>.wav`, named from `core/voice-lines.js`). A line without a clip is spoken by the browser in an en-US voice, preferring Samantha or Ava. One clip plays at a time, and each clip waits for the effect played just before it. Because the page reacts to snapshots, in follow mode it speaks a moment after the glasses. Sound is on for the simulation and off when following, so that the laptop does not echo the glasses into a camera microphone. On a follow page, V turns sound on; it is off again after every reload. The browser plays nothing until the first key or pointer press.

### Lens and readouts

- `stage/js/mirror.js` rebuilds the lens main screen in HTML from `lensModel()` and `stage/core/lens-mirror.css` (the CSS of the glasses page, scoped under `.mirror` by `tools/lens-css.js`). Each region is replaced only when its markup changes, so entry animations play once, as on the glasses.
- `stage/js/hud.js` draws the readouts, all taken from the snapshot: the event log (last 30 outcomes); the inputs (voice, heard, nod, camera, AI label check, link, frame count and age of the last frame); the four containers with their status; the figures (wells, drops, containers checked, stops, set aside, AI matches and conflicts, labels not checked, run time); the assessment; and the steps of the practical. The AI row reads `ONLINE`, `READY` (not used yet), `SCRIPTED`, `FALLBACK` (the AI failed or did not answer in time, and the scripted handwriting was used), `OFFLINE` or `OFF`.
- `stage/js/overlays.js` draws the verified card with the QR code, the title card, the operator panel and toasts (shown for 1.8 s).

The laptop page does not draw the bench photograph. The bench scan appears on the lens rack and in the container list.

## Run-record QR code and `stage/report.html`

Q shows the verified card. Its QR code encodes `reportUrl()` from `stage/js/overlays.js`: `<base>#r=<encodeReport(state)>&z=<offset>`, where the offset is the laptop's `getTimezoneOffset()` value in minutes at the time the practical was locked (`core/report.js`; the code is drawn by `stage/js/qr.js` with the vendored `stage/vendor/qrcode.mjs`). The base is the `?report=` value if one is given. Otherwise, on a page opened at localhost, the base is the first LAN address from `/link/status` followed by `/stage/report.html`, so that a phone on the same Wi-Fi network can open it; with no LAN address, the page shows the toast `QR POINTS AT LOCALHOST · PHONES CANNOT OPEN IT`. A page opened at its LAN address uses the `report.html` next to itself.

`stage/report.html` (`stage/js/report-page.js`) decodes the record from the link alone; nothing is fetched or stored. It shows the status, each reagent with how it was confirmed and the AI label result, the references and the stopped containers, with times in the clock zone of the bench. A damaged link shows an error message.

## Bench tool (`stage/bench-tool.html`)

The bench tool prepares the bench scan that the glasses play on "bench scan". It works on this laptop only:

1. Run `npm run bench -- <photo>` (`tools/make-bench.js`). The tool converts a HEIC, JPEG or PNG photograph with `sips` to `bench/source.jpg`, with the longest side at most 2400 px. That folder is not served, because a phone photograph can carry its location.
2. Open http://localhost:8787/stage/bench-tool.html. READ CODES uses the browser's `BarcodeDetector` (QR, Data Matrix and Code 128; Chrome on macOS). Correct a code in the list, drag on the photograph to add a box, and remove any extra boxes. Each row shows the verdict that the run rules give it.
3. Press PREVIEW AS THE SHOW to play the scan with `stage/js/bench-view.js`.
4. Press SAVE to post to `/bench/save`. `tools/bench-file.js` checks the request (at most 30 containers, codes of at most 64 characters, boxes inside the photograph, a JPEG of at most 6 MiB), names the scan `bench-YYYYMMDD-HHMMSS`, writes `stage/bench/<id>.jpg` first, then `core/bench-scan.js`, and then runs the core synchronisation.
5. Repack the glasses application so that it holds the same scan.

Without a photograph, `npm run bench -- --placeholder` draws a stand-in bench (it requires `rsvg-convert`): every container in `TUBES`, in bench order, each with its QR label, sample ID and handwriting.

## Lens preview (`stage/lens-preview.html`)

The lens preview shows twelve still frames of the lens, built from fixed run states through `core/rules.js`, `lensModel()` and `mirror.js`, with all motion frozen. It is intended for reviewing the lens design.

## Other tools

| Tool | Command | Purpose |
| --- | --- | --- |
| `tools/sync-core.js` | `npm run sync` | Copies `core/*.js` into `glasses/lib/core` and `stage/core`, and writes the container icons, the vendored QR encoder and `stage/core/lens-mirror.css`. |
| `tools/lens-css.js` | (used by the synchronisation) | `scopeLensCss()` scopes the lens CSS under `.mirror` and prefixes keyframe names with `m-`. |
| `tools/make-labels.js` | `npm run labels` | Writes `print/labels.html` (flag labels, a camera size test, the plate map, the Practical 12 sheet and a presenter card) and `print/container-labels.html`. |
| `tools/make-sounds.js` | `npm run sounds` | Synthesises the eight sound effects into `glasses/assets/sounds` and `stage/sounds`. |
| `tools/make-voice.js` | `npm run voice` | Records the missing lines of `core/voice-lines.js` (all lines with `--all`) as 16 kHz mono WAV files into `glasses/assets/voice` and `stage/voice`, and removes unused clips. Requires the Kokoro setup described at the top of the file and the macOS `afconvert` tool. |
| `tools/voice-tts.py` | (used by `make-voice.js`) | Runs Kokoro text-to-speech, trims the surrounding silence and evens the level. |
