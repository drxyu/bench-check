# Scenario and rules

All data is fictitious. The scenario is a first-year chemistry practical: a student adds reagent drops to a well plate while the glasses check each container. Code decides every outcome; the AI only reads handwriting, and it can stop a container but never approve one. For how actions reach these rules, see [Architecture](architecture.md).

## The practical (`core/scenario.js`)

`LAB` describes the Demo Teaching Lab, Bench 3, with the assay "Ion tests on an unknown solution". The plate goes to "the TA" (`instrument`, shown on the verified lens as `PLATE P-0012 · TO THE TA`). The technician is J. Sato (`JS`, the default sign-off) and the reviewer is M. Okafor (`MO`). `RUN_WORD` is `Practical`, and `DEMO_RUN_ID` is 12.

| Practical (`RUNS`) | Plate | Status | Samples (`SAMPLES`: ID, well, name, drops) |
| --- | --- | --- | --- |
| Practical 11 | P-0011 | verified | S-107 A1 potassium iodide 3, S-108 A2 lead nitrate 2 |
| Practical 12 (the demonstration) | P-0012 | ready | S-101 A1 silver nitrate 3, S-102 A2 barium chloride 2, CL-12 H11 chloride reference, SO-12 H12 sulfate reference |
| Practical 13 | P-0013 | queued | S-206 A1 copper sulfate 3, S-207 A2 sodium hydroxide 3 |

- `PRELOADED`: wells H11 and H12 were filled by `MO` at 10:38:00. They become `state.controls`, and `liveWellsFor(12)` leaves only A1 and A2 as live wells.
- `STEPS` has four steps. `LIVE_STEP` is 3 ("Test drops from the bottles"), which the lens shows as `STEP 3 OF 4`.
- `SEED_TIMELINE` is exported with seeded event times, but no module imports it.

## The containers (`TUBES` in `core/scenario.js`)

The bench holds four containers, numbered from left to right.

| Tag | Shape | Name | QR payload | Handwriting | Role | Result with the AI label check on |
| --- | --- | --- | --- | --- | --- | --- |
| T1 | `amber-bottle` | Amber bottle | `S-101\|T1` | S-101 | normal | A1, 3 drops; once A1 is done, a `duplicate` STOP |
| T2 | `glass-bottle` | Glass bottle | `S-102\|T2` | S-102 | normal | A2, 2 drops |
| T3 | `beaker` | Yellow beaker | `S-207\|T3` | S-207 | wrong-run | A `wrong-run` STOP (Practical 13) |
| T4 | `flask` | Red flask | `S-102\|T4` | S-108 | label-conflict | The barcode names A2; the handwriting S-108 gives a `label-conflict` STOP |

- With the AI label check off, the barcode alone decides, so T4 is sent to A2 like T2 (or receives a `duplicate` STOP once A2 is done).
- `plannedTagFor(sampleId)` names the normal container for a sample (S-101 is T1, S-102 is T2); the lens draws that container in a pending well.
- `core/containers.js` draws each shape as SVG: `containerSvg` for the laptop page and the printed labels, and `lensIconSvg` for the lens icon files (variants `''`, `-fill` and `-big`). `shapeFor(tag)` draws a tag outside `TUBES` as a plain `tube`, and `numberFor('T3')` returns `"3"`.

## Label codes (`core/codes.js`)

- A payload is `<sampleId>` or `<sampleId>|<tag>`. `parseCode` removes control characters, trims the text and converts it to upper case. The sample ID must match `^[A-Z]{1,4}-\d{2,4}$` and the tag must match `^T\d{1,2}$`. The function returns `{ ok: true, sampleId, tag }` or `{ ok: false, reason: 'empty' | 'malformed' }`.
- `readCodes(list)` counts distinct cleaned values and returns `none`, `many` (no decision) or `one` with the parsed code. The same code read twice counts once.

## Run state and `reduce` (`core/rules.js`)

`createState(runId)` holds `runId`, `plate`, `locked`, `lockedAt`, `wells` (each `{ well, sampleId, status, at, via, tag, labelCheck }`), `controls`, `target`, `stop`, `setAside`, `verified`, `bench`, `log` and `seq`.

`reduce(state, action)` is pure: it returns `{ state, outcome }` and never modifies its input. Each handled outcome is appended to `state.log` and increments `seq`. `repeat` and unknown action types return the same state and are not logged.

| Action | Fields | Sent by the controller for |
| --- | --- | --- |
| `lock` | | "start run", or a tap on the standby screen |
| `check` | `codes`, `ai` | A camera read or a read injected from the laptop |
| `label` / `labelTimeout` | `sampleId`, `tag`, `handwriting` / `why` | The result, timeout or error of the AI label check |
| `confirm` | `well` (or null), `via` (`voice`, `nod`, `tap`, `operator`) | "done", "A1 done", a nod or a tap |
| `setAside` | | "set aside", or a tap on a STOP |
| `benchScan` | `codes`, `scanId` | "bench scan" (codes from `core/bench-scan.js`) |
| `finish` | `by` (default `JS`) | "finish run", or a tap when every well is done |

A `check` is decided in this order:

1. Not locked: `not-locked`. Verified: `verified-already`. An open STOP: `stop-active`.
2. `readCodes`: nothing read gives `no-read`, two codes give `two-codes`, and one code that is not a sample label gives `not-sample`. These outcomes keep the current target and open no STOP.
3. `sampleVerdict`: an unknown ID gives `no-record`; an ID from another practical gives `wrong-run`; a control or a well already done gives `duplicate` (naming the well); a Practical 12 ID with no live well gives `no-record`.
4. Otherwise `target`. The label check starts as `pending` when `ai` is true, and as `off` otherwise. The same sample and tag already in hand is a repeat and keeps its label check; a different container replaces the target.

A STOP clears the target and blocks `check`, `confirm`, `finish` and `benchScan` until `setAside` records it in `state.setAside`.

### Label check

`normalizeHandwriting` converts the text to upper case, removes spaces and accepts `^([A-Z]{1,4})-?(\d{2,4})$`, so `s 108` and `S108` read as `S-108`, while `S-1O8`, `smudge` or two IDs read as unreadable. A result counts only for the pending target with the same sample and tag; any other result gives `label-stale`. The well records the final state: `match`, `unsure`, `skipped` or `off`.

- The same ID as the barcode gives `label-ok`. Unreadable handwriting gives `label-unsure`; the confirm is allowed and the well records `unsure`. A timeout or an AI error gives `label-skipped`.
- A different ID gives a `label-conflict` STOP with `printed` and `handwriting`. This fails safe, but it can stop a correct container. Observed on the device in December 2026: the AI read the amber bottle's handwriting "S-101" as "S-121", which stopped a correct container.

## Outcome codes

`OUTCOME_CODES` lists all 30 codes, and `STOP_REASONS` lists the four STOP codes. `present()` in `core/present.js` assigns each code a tone, a sound, a spoken line, a lens notice and a log line. Every refusal with the `warn` tone also shows a short lens notice, for example `NO READ · HOLD CLOSER`.

| Code | When | Tone, sound | Spoken line or lens notice |
| --- | --- | --- | --- |
| `run-locked` | The first lock | ok, tick | "Practical 12 is set. Two reagents today, wells A1 and A2." |
| `already-locked` | A second lock | info | Log only |
| `not-locked` | A check, label result, confirm, set aside or finish before the lock | warn, low | `START THE PRACTICAL FIRST` |
| `verified-already` | A check, label result, confirm, set aside, finish or bench scan after sign-off | info, low | `PRACTICAL ALREADY VERIFIED` |
| `stop-active` | A check, confirm, finish or bench scan during a STOP | warn, low | "Set that one aside first." |
| `no-read` | No code read | warn, low | "I can't read that one. Bring it a bit closer." |
| `two-codes` | Two codes in view | warn, low | "I can see two labels. Hold up just one." |
| `not-sample` | One code that is not a sample label | warn, low | "That's not a sample label." |
| `no-record` | A sample ID in no practical | stop, buzz | "Stop. I can't find this one in any practical. Put it to one side." |
| `wrong-run` | A sample ID from another practical | stop, buzz | "Stop. That one's for Practical 13. Put it to one side." |
| `duplicate` | A control or a well already done | stop, buzz | "Stop. You've already used this one, in A1." |
| `label-conflict` | The handwriting names another ID | stop, buzz | "Stop. The handwriting doesn't match the label. Put it to one side." |
| `target` | A container is accepted | info, tick | The drop line ("Silver nitrate. Three drops into A1.") only when the label check is `off`; silent on a repeat |
| `label-ok`, `label-unsure`, `label-skipped` | The label check ends | ok or info | The drop line |
| `label-stale` | A late or unrelated label result | info | Log only |
| `confirmed` | Drops confirmed | ok, chime | On the last well: "That's both wells. Say finish run when you're ready." ("Tap to finish" when voice is not available) |
| `no-target` | A confirm with no container checked | warn, low | "Pick up a container and check it first." |
| `wrong-well` | The spoken well differs from the target | warn, low | "Those drops go into A1, not A2." |
| `label-pending` | A confirm while the AI reads | warn, low | `CHECKING LABEL · WAIT` |
| `set-aside` | A STOP is set aside | ok, tick | Silent |
| `target-cleared` | Set aside with a target and no STOP | info, tick | Silent; no drops are recorded |
| `nothing-to-set-aside` | Nothing is open | info, low | `NOTHING TO SET ASIDE` |
| `finish-refused` | Wells are missing | warn, low | "Not yet. A2 still needs its drops." and `1 OF 2 DONE · MISSING A2` |
| `verified` | Every live well is done | ok, fanfare | "Practical 12 is verified. Nice work." |
| `bench-scanned` | A bench scan is recorded | ok or warn, tick | The bench line (see below) |
| `tube-in-hand` | A bench scan with a target | warn, low | "Finish with this container first." |
| `repeat` | "repeat" | info | The line for the current state |
| `unknown-action` | An unknown action type | info | Log only |

## Voice intents (`core/intent.js`)

`parseUtterance(text)` converts the text to lower case, turns punctuation into spaces and drops trailing filler words (`this`, `that`, `these`, `those`, `it`, `the`, `a`, `at`, `tube`, `now`, `please`). The remaining words must match a command, either as written or by sound (see below); anything else returns `null` and is ignored.

| Intent | Phrases (examples) |
| --- | --- |
| `check` | check, check tube, check it, scan, scan tube, checks, czech |
| `benchScan` | bench scan, scan bench, scan the bench, scan the rack, check the bench |
| `confirm` | done, loaded, confirm, confirmed (no well); `<well> done`, for example "A3 done", "a three done", "well A3 is done" |
| `setAside` | set aside, set it aside, set a side, put it aside, aside |
| `finish` | finish run, finish, finished, finnish run, sign off |
| `start` | start, start run, start the run, start/open/load run 12 (or twelve) |
| `repeat` / `help` | repeat, say again, which well / help, what can I say |

- Wells: rows A to H by letter or by sound ("hey" is A, "aitch" is H), and columns 1 to 12 as digits or words. "done" also matches by sound ("A1 dawn"), but a bare "down" does not.
- `bySound` compares consonant keys for check, set aside, put aside, finish run, start run, bench scan, scan bench and repeat, so "chuck" or "jack" counts as a check. No two of these commands share a key.
- `BOOST_PHRASES` and `VOICE_CONTEXT` are passed to the glasses recognizer (`glasses/lib/caps/voice.js`). The tests check that no spoken line parses as a command.

## Voice lines (`core/present.js`, `core/voice-lines.js`)

- `present.js` builds every line from the state: the drop line from `SAMPLES` (`dropLine`), the bench line (`benchLine`), the lock line, the finish lines and `HELP_LINE`.
- `VOICE_LINES` lists the 15 lines that have recorded clips. `clipName` hashes the text (FNV-1a) to `v-xxxxxxxx`. The clips are stored in `glasses/assets/voice/` and `stage/voice/` and are produced by `npm run voice`. A reworded line receives a new name, so it never plays an old clip; until it is recorded, it is spoken live with speech synthesis.
- `createClipPlayer` plays one clip at a time: a new line stops the previous one, and a clip waits until the sound effect just played has ended (`EFFECT_MS`), plus 120 ms.

## Timers (`core/timers.js` and the time constants)

`clearTimer(id)` skips `null` and `undefined`, because `clearTimeout(null)` throws on the glasses runtime. `timers` is the default timer pair injected into the controller.

| Constant | Value | File | Meaning |
| --- | --- | --- | --- |
| `STEP_BUDGET_MS` | 8000 | `core/controller.js` | From "check" to the label verdict; then the fallback or `labelTimeout` |
| `NOTICE_MS`, `FLASH_MS`, `HEARD_MS` | 2600, 1500, 4000 | `core/controller.js` | Lifetimes of the lens notice, the flash and the heard line |
| `BENCH_SCAN_MS` | 1800 | `core/controller.js` | Bench scan animation before the result |
| `LABEL_DELAY_MS` | 1400 | `core/script.js` | Simulated AI read in the simulation on the laptop page |
| `READ_TIMEOUT_MS` | 5000 | `glasses/lib/caps/camera.js` | One camera read |
| `SCRIPTED_READ_MS` | 1300 | `glasses/lib/caps/vision.js` | Scripted handwriting read |

## Bench scan (`core/bench-scan.js`)

`BENCH_SCAN` is one photograph read before the demonstration: `id` (`bench-20261204-171700`), `photo`, `size` (1920 x 1080) and `tubes` (`code`, and `box` as fractions). The bench tool on the laptop page writes it through `POST /bench/save`. The controller replays these codes and does not use the camera.

The `benchScan` rule works before or after the lock. It is refused after sign-off, during a STOP or with a container in hand. It never changes the run, only `state.bench` (`at`, `scanId`, `tubes`, `forRun`, `toCheck`). Each container receives the verdict that a check would give at that moment: `ok`, `wrong-run`, `no-record`, `duplicate`, `unreadable`, or `same-id` when an otherwise valid sample ID appears on more than one container (every copy receives `also`, which lists the others). Later confirms do not rewrite the verdicts; a new scan replaces them. With the current data, T1 is `ok` for A1, T2 and T4 are `same-id`, and T3 is `wrong-run`, so the glasses say "I see four containers. One's ready for Practical 12, three need a closer look." `benchVerdict` (`core/view.js`) provides the short wording for the lens and the long wording for the big screen.

## Run record (`core/report.js`)

`encodeReport(state)` packs the run into URL-safe base64 of an ASCII JSON array `[1, runId, lockedAt in seconds, wells, stops, verified]`. Each well holds a time offset (or -1), a via code (`v`, `n`, `t`, `o`) and a label code (`m`, `u`, `s`, `o`). Each stop holds the sample ID, the tag, a reason code (`w`, `r`, `d`, `c`), an offset, and the practical, well or handwriting. `verified` is `[offset, by]` or 0. Only STOPs that were set aside are included. `decodeReport` returns `null` for any malformed input and adds names, details, drops and controls from the scenario. The laptop page links to `report.html#r=<record>&z=<offset>`; `zoneFromLink` accepts offsets within 840 minutes.

## Demo script (`core/script.js`)

`DEMO_BEATS` (23 beats, `RUN_OF_SHOW_MS` 246000 ms) drives the autopilot, and `PLAYBOOK` (13 steps) drives the Space key in the simulation. `seedTime` maps `seedAt` to local time on 17 December 2026. `MOCK_TUBE_ORDER` (T1, T3, T4, T1, T2) is the order in which the mock camera hands out containers; `scriptStep` advances only when the container read is the one expected next.

| Beats | Action | Outcome |
| --- | --- | --- |
| B1, N1 | "bench scan", "start run" | 4 containers, 3 to check; practical locked |
| N2, N3 | Check T1, "done" | The AI reads S-101; A1 confirmed |
| E3, E4 | "A2 done", "finish run" | `no-target`, `finish-refused` |
| E1, N5 | Check T3, "set aside" | `wrong-run` STOP, set aside |
| E2, E2b | Check T4, "set aside" | `label-conflict` STOP (S-108), set aside |
| L1-L4 | Loud room on, tap with T1, tap, loud room off | `duplicate` STOP (in A1), set aside by tap |
| O1-O4 | AI offline, check T2, nod, AI online | A2 confirmed by nod; label not checked |
| N8, qr | "finish run" | Verified with 3 set aside; run-record QR code |

With the AI offline, the label check is `off` on the glasses (the AI switch is set to `off`) and `skipped` in the simulation (a simulated AI error). Title and caption beats change only the laptop page. See [Demo runbook](demo-runbook.md).
