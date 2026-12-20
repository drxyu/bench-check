# Troubleshooting

Each section lists a symptom, its causes and the remedy. Log lines are glasses log lines, written `tag | text`; [Build and deploy](build-and-deploy.md#confirm-the-build) explains how to read them on the laptop. The laptop keys named below work on the laptop page while it follows the glasses (see [Laptop page and tools](stage.md)).

## Glasses still on the old build

The `page | load build <id>` line shows an older id, or the lens behaves like the previous code.

| Cause | Remedy |
| --- | --- |
| The `.aix` file was uploaded under a name used before; the CDN caches by file name | Copy `dist/bench-check.aix` to a name never uploaded before (`dist/bench-check-<build>.aix`, with a suffix such as `-r2` if needed) and upload it again. `curl -sI https://arapp.rokidcdn.com/metis/<file name>` must return `200` and the local file's size |
| AIUI Studio holds a different file | Open the package information and compare File MD5 with `md5 -q` of the local file |
| The application was opened before the glasses fetched the build | The phone reports only "update command sent to glasses". Close the application, wait two to four minutes and open it again |
| The update command was lost | Send Update glasses resource again from the phone, on normal Wi-Fi |

Rely only on the log line. When it shows the new id, the following `settings | {...}` line shows the switches that the build runs with.

## Laptop page shows WAITING FOR GLASSES

The laptop page is connected to the local server but has received no snapshot from the glasses, or the local server reports the glasses as absent. LINK DOWN instead means that the laptop page has lost its own stream to the local server.

| Cause | Remedy |
| --- | --- |
| The glasses are asleep or have lost Wi-Fi. Observed in December 2026: the link then drops without a close | Wake the glasses and check their Wi-Fi. The laptop page reconnects when they return |
| The application is not open on the glasses | Open it. The glasses send their screen as soon as the link is up |
| The build has no link URL (it was packed without `--link`) | `LINK_URL` in `dist/build/glasses/lib/config.js` is empty, and the lens shows no LINK chip. Repack with `--link` and deploy again |
| The link URL in the build is not this laptop (another Wi-Fi network, a new IP address) | Compare `LINK_URL` with the `lan` address that the local server prints, or with the `lan` field of `curl -s http://localhost:8787/link/status`. The pack tool warns when the host is not an address of the laptop. Put both devices on the same Wi-Fi network, or repack with the correct address |
| The LAPTOP LINK switch was turned off on the glasses | The change is stored, and a new build does not override it. Turn the switch on in the System panel; no laptop command reaches the glasses while the link is off. Observed in December 2026: the System panel was not usable by the wearer in practice |
| LINK DOWN: the local server is not running | Start it with `npm run stage` |

The local server passes a command at once to an open command stream and gives a polling client only commands less than 5 s old, so keys pressed while the glasses are away are not replayed later.

## Laptop page shows SIMULATION

The page was opened with `?mode=sim`. Without that parameter the page always follows the glasses, and neither Space nor G switches it to the simulation. Open http://localhost:8787/stage/ without a query. On a `?mode=sim` page, G switches to following the glasses only until the next reload.

## NO READ · HOLD CLOSER

After "check", the lens shows READING LABEL and then `NO READ · HOLD CLOSER`, and the glasses say "I can't read that one. Bring it a bit closer."

- The camera looks only for QR codes, frame after frame, until it finds one or 5 s pass.
- Observed on the device in December 2026: one look took 0.5 to 3.5 seconds; the amber bottle label read in about 0.6 seconds, the flask and the beaker in about 2.5 seconds, and the glass bottle label never read.
- A miss leaves the camera on, so the next check starts looking at once. A camera error or time-out closes the camera (`camera | real read failed: <detail>`), and the next check opens it again.
- The lines `camera | look <n>: grab <ms> ms, read <ms> ms, <k> code(s)` and `camera | no code in <n> looks over <ms> ms` show what happened.

Remedy:

1. Hold the container still, with the label facing the glasses and a little closer, and check again.
2. If it still does not read (as with the glass bottle), press Shift+1 to Shift+4 on the laptop. The glasses then take that container's code in place of the camera read (Shift+2 is the glass bottle). The AI label check still runs and takes its own photo. A plain digit key only selects the scripted next container and then runs a normal camera check, so it does not help with the real camera.

`TWO LABELS IN VIEW · HOLD ONE` means that two codes were in the frame: hold up one container. `NOT A SAMPLE LABEL` means that the QR code is not in the label format.

## The AI label check stops a correct container

The lens shows STOP with an AI chip, `LABEL CONFLICT` and, for example, `BARCODE S-101 · HANDWRITING S-121` for a container that is correct.

- Any readable handwriting that differs from the barcode (after conversion to upper case and removal of spaces) stops the container; an unreadable answer only marks the label `LABEL UNREADABLE`. Observed on the device in December 2026: the AI read the amber bottle's handwriting "S-101" as "S-121", which stopped a correct container.
- A wrong answer is used as given. With the AI label check on `auto`, only a failed answer, or no answer within the 8 s check budget, falls back to the scripted handwriting.

Remedy:

1. Set the container aside (tap, or say "set aside"). Nothing else is accepted while a STOP is open.
2. Press X on the laptop: AI offline (`vision` = `off`).
3. Check the container again. No label check runs now; the barcode decides.
4. Press X again to restore the AI label check (`vision` = `auto`).

The switch is stored on the glasses, so AI offline remains in effect after the application is reopened, until X is pressed again. For a scripted AI label check that passes the correct containers but still stops the relabeled flask, send `vision` = `mock` while the glasses are linked:

```sh
curl -s -X POST http://localhost:8787/link/command -H 'content-type: application/json' \
  -d '{"command":{"type":"setting","key":"vision","value":"mock"}}'
```

This setting is also stored. X then switches it to `off`, and X again to `auto`.

## A spoken command is not heard

Nothing happens after speaking, and no `HEARD "..."` line appears on the lens.

- When the recognizer is not listening, the lens prompts switch to tap wording (`TAP TO CHECK`, `TAP WHEN DONE`).
- Speech that is not a command is ignored and logged as `heard | "<text>" -> ignored`. The commands are defined in `core/intent.js`.

A tap performs what the lens asks: on standby it starts the run; on the ready screen it checks the container, or finishes the run once every well is done; on the target screen it confirms the well; on a STOP it sets the container aside. A nod also confirms on the target screen. Each tap also restarts the listener if it has stopped, except within 30 s of a give-up that followed a tap.

From the laptop: L start run, B bench scan, C check, D done (sent as "<well> done"), S set aside, F finish run, H help, Enter tap, Y nod. The spoken commands (L, B, C, D, S, F and H) appear on the lens as `OPERATOR "..."` while SHOW WHAT I HEARD is on. Z (loud room) sets the glasses' `voice` switch to `mock`, so the prompts ask for taps; Z again sets it back to `auto`. Like X, this setting is stored on the glasses.

The bench scan, and setting aside a checked container without adding drops, have no tap; use the voice, or B and S on the laptop.

## Bench scan with a container in hand

"Bench scan" is answered with "Finish with this container first." and `FINISH OR SET ASIDE THIS ONE FIRST`.

A checked container is still open. Either confirm it (done, nod or tap), or say "set aside" to put it back without adding drops, and then scan the bench again. During a STOP the bench scan is answered with `SET IT ASIDE FIRST`; after the practical is verified it is refused. The glasses do not use the camera for the bench scan: they play a 1.8 s scan and then load the prepared scan in `core/bench-scan.js`.

## Leaving the application

- Back on a side panel (plate map, log, System) first returns to the main lens.
- During a run (locked and not verified), the first back shows `RUN IN PROGRESS · BACK AGAIN TO EXIT`; a second back within 2.6 s leaves the application.
- On standby, or after the practical is verified, back leaves at once.
- The run state is not stored. A closed application opens again at standby; the switches are kept.

## No sound on the laptop

- While it follows the glasses, the laptop page is silent so that the laptop does not echo the glasses. Press V for sound (`STAGE SOUND ON`). The laptop page then plays the same sounds and voice lines as each snapshot arrives, shortly after the glasses.
- The browser plays nothing until the first key press or click on the page.
- A reload turns the sound off again. The `?mode=sim` page has sound on by default.
