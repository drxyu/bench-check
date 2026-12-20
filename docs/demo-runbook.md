# Demo runbook: the live run on real glasses

The operator's run of the Bench Check demo on Rokid Glasses with the laptop following them. Every spoken line and lens text below is taken from `core/present.js`, `core/view.js`, `core/lens-model.js` and `core/voice-lines.js`; the bench and the run order from `core/scenario.js` and `PLAYBOOK` in `core/script.js`. The class, the practical and the reagents are made up. For the rules behind each STOP see [scenario-and-rules.md](scenario-and-rules.md); for the laptop page see [stage.md](stage.md).

## Setup

1. **Bench**, left to right, labels facing you (`TUBES` in `core/scenario.js`):

   | # | Container | QR code | Write by hand |
   | --- | --- | --- | --- |
   | 1 | Amber bottle | `S-101\|T1` | S-101 |
   | 2 | Glass bottle | `S-102\|T2` | S-102 |
   | 3 | Yellow beaker | `S-207\|T3` | S-207 (it belongs to Practical 13) |
   | 4 | Red flask | `S-102\|T4` | S-108 (not S-102: this is the AI trap) |

   The labels print from http://localhost:8787/print/container-labels.html (`npm run labels` regenerates it).
2. **Stage server** running on the laptop: `npm run stage`. Start it once; a second copy cannot take port 8787. It prints the laptop's Wi-Fi address (`lan: ... (glasses link URL: http://<ip>:8787)`). The build on the glasses must have been packed with that same address (`npm run pack -- --link http://<ip>:8787`); if the laptop's address changed, repack ([build-and-deploy.md](build-and-deploy.md)).
3. **Laptop page**: http://localhost:8787/stage/ in full screen. Any URL except `?mode=sim` follows the glasses. Until they link, the tab title and the HUD say WAITING FOR GLASSES.
4. **Laptop sound** is off on this page so it does not echo the glasses. V turns it on (the same lines, a moment after the glasses); it needs one key press first and is off again after a reload.
5. **Glasses and laptop on the same Wi-Fi.**

### New build only

- Upload a new build in AIUI Studio, then on the phone, on normal Wi-Fi: Hi Rokid app > Settings > Developer Options > AIUI > Update glasses resource. It only says "update command sent to glasses".
- Wait 2-4 minutes before opening the app. Opening it sooner loads the old build; sometimes the command has to be sent again.
- Confirm the build: right after opening the app, the glasses log has `load build <id>` (tag `page`), then a `settings` line with the effective switches. The log travels in each snapshot; from the laptop: `curl -sN http://localhost:8787/link/stream | grep -o 'load build [^"]*'`. Details in [build-and-deploy.md](build-and-deploy.md).

## Open the app

1. Glasses on. Say "Hi Rokid, open Bench Check".
2. The lens shows BENCH CHECK, RIGHT BOTTLE · RIGHT WELL, PRACTICAL 12 READY · 2 REAGENTS · PLATE P-0012 and `SAY "START RUN" OR TAP`. Top right: the MIC, CAM, AI and LINK chips; LINK lit means the laptop link works. CAM and AI stay dim until first used.
3. Wait until the laptop says LIVE FROM GLASSES.
4. Press R on the laptop for a fresh run (on the glasses and the laptop).
5. Glance at the laptop's INPUTS rows: VOICE LISTENING, NOD TO CONFIRM ARMED, AI LABEL CHECK not OFF. X and Z are stored on the glasses and survive an app restart; if one is still on, press it again.

## The run

Say the words in quotes and let the glasses finish talking before the next one. To read a label, hold it flat, facing you, about 20 cm in front of the glasses, one container in view, and keep it still until the glasses speak. A label read looks for the QR code for up to 5 s; the read and the AI handwriting check share 8 s from "check".

| # | You do | The glasses say | The lens shows |
| --- | --- | --- | --- |
| 1 | Nothing checked yet, say "bench scan" | "I see four containers. One's ready for Practical 12, three need a closer look." | SCANNING BENCH, then BENCH SCAN · 4 CONTAINERS with the four outlines (A1, 2 COPIES, PRAC 13, 2 COPIES) and 1 FOR PRACTICAL 12 · 3 TO CHECK |
| 2 | Say "start run" | "Practical 12 is set. Two reagents today, wells A1 and A2." | PRACTICAL 12 LOCKED · 2 REAGENTS · WELLS A1 AND A2, then STEP 3 OF 4 with wells A1, A2 and `PICK UP A CONTAINER · SAY "CHECK"` |
| 3 | Pick up 1 (amber), say "check" and wait | "Silver nitrate. Three drops into A1." | READING LABEL, then S-101 SILVER NITRATE with CHECKING HANDWRITING and AI LABEL CHECK, then 3 DROPS FROM THIS CONTAINER INTO A1 with LABEL MATCHES |
| | Pretend 3 drops, say "done" | (chime) | DONE · 1 OF 2 |
| 4 | Pick up 3 (beaker), say "check" | "Stop. That one's for Practical 13. Put it to one side." | STOP · WRONG PRACTICAL: S-207 · NOT IN PRACTICAL 12 · FOR PRACTICAL 13 · DO NOT ADD DROPS |
| | Put it down, say "set aside" | (tick) | `PICK UP A CONTAINER · SAY "CHECK"` |
| 5 | Pick up 4 (flask), say "check" and wait | "Stop. The handwriting doesn't match the label. Put it to one side." | CHECKING HANDWRITING, then STOP · LABEL CONFLICT (AI chip) · BARCODE S-102 · HANDWRITING S-108 |
| | Put it down, say "set aside" | (tick) | `PICK UP A CONTAINER · SAY "CHECK"` |
| 6 | Pick up 1 again, say "check" | "Stop. You've already used this one, in A1." | STOP · ALREADY USED: S-101 · IN WELL A1 |
| | Put it down, say "set aside" | (tick) | `PICK UP A CONTAINER · SAY "CHECK"` |
| 7 | Pick up 2 (glass), say "check" and wait | "Barium chloride. Two drops into A2." | S-102 BARIUM CHLORIDE, CHECKING HANDWRITING, then 2 DROPS FROM THIS CONTAINER INTO A2 |
| | Pretend 2 drops, nod | "That's both wells. Say finish run when you're ready." | DONE · 2 OF 2, then `ALL DROPS IN · SAY "FINISH RUN"` |
| 8 | Say "finish run" | "Practical 12 is verified. Nice work." | PRACTICAL VERIFIED · 2 OF 2 WELLS · 3 STOPPED · SET ASIDE |
| | Press Q on the laptop | | The laptop shows PRACTICAL 12 VERIFIED with the record QR |

Notes on the run:

- Step 1 works before or after "start run", as long as no container is checked, no STOP is open and the practical is not verified. It plays a prepared scan (`core/bench-scan.js`), not a live photo.
- Step 3 and 7: the drop line is spoken only once the AI handwriting check clears. With the AI on `auto`, an AI that fails or has not answered within the 8 s uses the scripted handwriting instead; the laptop's AI LABEL CHECK row then reads FALLBACK.
- Step 5 is the AI moment: the barcode S-102 is a valid Practical 12 reagent; only the handwriting stops it.
- Step 7: the last confirm says "Tap to finish when you're ready." instead when the mic is not listening.
- The QR points at the laptop's Wi-Fi address, so a phone on the same Wi-Fi opens the record.

## Touchpad and button

A single tap does what the lens asks (`tap()` in `core/controller.js`):

| Lens | A tap does |
| --- | --- |
| Standby | Start run |
| Ready, wells left | Check (reads a label) |
| Ready, all drops in | Finish run |
| Container in hand | Done |
| STOP | Set aside |

A tap cannot start a bench scan. Never say "Hi Rokid" and never long-press the touchpad during the run. To leave the app, double-tap (back): during a run the lens first shows RUN IN PROGRESS · BACK AGAIN TO EXIT, and a second double-tap while it shows (2.6 s) leaves.

## Recovery

| You see or hear | What happened | Do |
| --- | --- | --- |
| NO READ · HOLD CLOSER, "I can't read that one. Bring it a bit closer." | No QR code in 5 s; the camera stays on | Hold the label still and say "check" again, or press Shift+number (1-4) on the laptop |
| TWO LABELS IN VIEW · HOLD ONE | Two codes in view | Only one container in view, "check" again |
| SET IT ASIDE FIRST, "Set that one aside first." | A STOP is still open | Say "set aside" or tap |
| CHECK A CONTAINER FIRST | "done" or a nod with nothing checked | Check a container first |
| CHECKING LABEL · WAIT or READING LABEL · WAIT | "done", nod or tap while a label is read | Wait for the drop line |
| "Not yet. A2 still needs its drops." | "finish run" too early | Finish the missing well |
| FINISH OR SET ASIDE THIS ONE FIRST | "bench scan" with a container checked | Say "set aside", then "bench scan" |
| A command not heard | Mic missed it | Tap once, or press its key on the laptop (table below) |
| No reaction to a nod, or the prompt says `SAY "DONE"` without OR NOD | Head tracking not running | Say "done" or tap |
| The amber bottle stops with LABEL CONFLICT | The AI misread the handwriting (once S-101 as S-121) | Say "set aside", then "check" it again; a set-aside container can be checked again |
| The flask gets "Barium chloride. Two drops into A2." | The AI found no readable handwriting (LABEL UNREADABLE) or read S-102 | Say "set aside": it goes back with no drops, and the run continues without that STOP |
| Laptop: WAITING FOR GLASSES mid-run | The glasses slept or lost Wi-Fi | Wake them; if Bench Check is still open they reconnect by themselves and resend the screen; otherwise open it again |
| Laptop: SIMULATION | That is the `?mode=sim` page | Open http://localhost:8787/stage/ |
| Laptop: LINK DOWN | The page lost the stage server | Check the terminal running `npm run stage` |

Shift+number only works once the glasses have finished their own read (after NO READ), not while READING LABEL is on the lens: a check during a camera read is ignored. The AI handwriting check still runs on its own photo. In field tests the glass bottle's label never read by camera; be ready to press Shift+2 at step 7. The amber label read in about 0.6 s, the flask and the beaker in about 2.5 s.

Do not press X (AI offline) before step 5: with the AI off the flask goes by its barcode alone and is cleared for A2.

## Starting over

Press R on the laptop, only while it says LIVE FROM GLASSES: a command sent while the glasses are not linked is lost after 5 s. R resets the run on the glasses, clears the bench scan and puts the laptop back to step 1, so the run starts again at "bench scan". R does not change the X and Z switches.

## Laptop keys during the run

| Key | Does |
| --- | --- |
| R | Fresh run on the glasses and the laptop |
| Shift+1-4 | Take container 1-4 as read, in place of the camera |
| Enter / Y | Tap / nod |
| B, L, C, D, S, F | Say "bench scan", "start run", "check", "`<well>` done", "set aside", "finish run" (the lens shows `OPERATOR "..."`) |
| Q / T / Esc | Record QR card / title card / close the cards |
| V | Laptop sound on/off |
| X / Z | AI offline / loud room (mic off, tap and nod only) on the glasses, stored until pressed again |
| O | Every key; it covers part of the lens, close it before recording |

Avoid during a live run: A (the autopilot plays the video script against the glasses, loud-room and AI-offline beats included) and K (changes the laptop's clock). Space and G do nothing on this page.
