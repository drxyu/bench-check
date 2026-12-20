# Bench Check

Bench Check is a hands-free reagent check for a school chemistry practical, built for Rokid Glasses. It was
developed as a hackathon demonstration. All data in it (the laboratory, the practical, the people and the
reagents) is fictitious.

## Overview

Before the practical, the wearer says "bench scan". The application reviews every container on the bench from a
single prepared photograph and reports which containers need a closer look.

During the practical, the wearer holds up a container and says "check". The glasses read the container's QR label
and show the well it belongs in and the number of drops. The wearer confirms by voice ("done"), by nodding, or by
tapping the touchpad. A container is stopped with a full-screen warning when it:

- belongs to another practical,
- has no record,
- has already been used in this practical, or
- carries handwriting that does not match its label.

The rules are applied by code. The AI label check only reads the handwriting on a container. It can stop a
container but can never approve one.

A laptop page mirrors the glasses during the demonstration and offers operator controls. A phone page shows the
run record once the practical is verified.

## Demo video

The simulated run on the laptop page, at double speed and without sound (1 minute 54 seconds).

https://github.com/user-attachments/assets/84db2879-f47f-426c-9156-d999fcd51251

The same video is in the repository: [docs/media/bench-check-simulation.mp4](docs/media/bench-check-simulation.mp4).

## Demo setup

<img src="docs/images/demo-setup.jpg" width="380" alt="The four labelled containers used in the demonstration">

<sub>The four labelled containers used in the demonstration, left to right: amber bottle, glass bottle, yellow beaker, red flask.</sub>

Label sheet: [Bench Check · Container labels.pdf](demo/Bench%20Check%20%C2%B7%20Container%20labels.pdf). Print it at 100% scale;
[step 4](#4-make-the-container-labels) explains the handwritten IDs.

## Screenshots

The laptop page during a run (shown here in the simulation). The centre panel is what the wearer sees in the glasses.

<table>
<tr><td width="50%"><img src="docs/images/screenshot1.jpg" width="400" alt="Bench scan: four containers, one for Practical 12, three to check."><br><sub>Bench scan: four containers, one for Practical 12, three to check.</sub></td><td width="50%"><img src="docs/images/screenshot2.jpg" width="400" alt="STOP: the beaker (S-207) belongs to Practical 13."><br><sub>STOP: the beaker (S-207) belongs to Practical 13.</sub></td></tr>
<tr><td width="50%"><img src="docs/images/screenshot3.jpg" width="400" alt="Set aside; the glasses wait for the next container."><br><sub>Set aside; the glasses wait for the next container.</sub></td><td width="50%"><img src="docs/images/screenshot4.jpg" width="400" alt="STOP: the AI label check finds handwriting S-108 on a label coded S-102."><br><sub>STOP: the AI label check finds handwriting S-108 on a label coded S-102.</sub></td></tr>
<tr><td width="50%"><img src="docs/images/screenshot5.jpg" width="400" alt="STOP: S-101 has already been used in well A1."><br><sub>STOP: S-101 has already been used in well A1.</sub></td><td width="50%"><img src="docs/images/screenshot6.jpg" width="400" alt="Reading a label after &quot;check&quot;."><br><sub>Reading a label after "check".</sub></td></tr>
<tr><td width="50%"><img src="docs/images/screenshot7.jpg" width="400" alt="Accepted: barium chloride, two drops into well A2; the handwriting matches."><br><sub>Accepted: barium chloride, two drops into well A2; the handwriting matches.</sub></td><td width="50%"><img src="docs/images/screenshot8.jpg" width="400" alt="Practical verified: two of two wells, three containers stopped."><br><sub>Practical verified: two of two wells, three containers stopped.</sub></td></tr>
</table>

## Repository layout

| Path | Contents |
| --- | --- |
| `core/` | Rules, scenario data, voice lines and the lens model, shared by the glasses and the laptop. Edit here, then run `npm run sync`. |
| `glasses/` | The Rokid AIUI application: the Ink page and the device capabilities. `glasses/lib/core/` is a generated copy of `core/`. |
| `stage/` | The laptop page, the phone run record (`report.html`) and the bench tool (`bench-tool.html`). `stage/core/` is a generated copy of `core/`. |
| `tools/` | The local server, the core sync, the glasses packager and the asset generators. |
| `test/`, `core/test/` | Unit tests. |
| `print/` | Generated printable container labels. |
| `demo/` | The printable label sheet and a photograph of the demonstration containers. |
| `docs/` | Project documentation. |

## Requirements

- Node.js 20 or later.
- Rokid Glasses paired with the Hi Rokid phone application, and access to AIUI Studio, to run the application on
  the glasses.
- Optional: Python 3 with the Kokoro text-to-speech model, to regenerate the voice clips (`tools/make-voice.js`),
  and `rsvg-convert`, to regenerate the icons.

## Reproducing the demo

The steps below take the project from a fresh checkout to a live demonstration on the glasses. Steps 6 to 8
describe AIUI Studio and the Hi Rokid application as they behaved in December 2026.

### 1. Prepare the hardware

- Rokid Glasses paired with the Hi Rokid phone application, with Developer Options available in that application.
- A Mac with Node.js 20 or later and Google Chrome.
- The laptop and the glasses on the same Wi-Fi network.
- An AIUI Studio Global account (https://aiui-global.rokid.com/).
- Four containers: an amber bottle, a clear glass bottle, a yellow beaker and a red flask.

### 2. Get the code

```sh
git clone https://github.com/drxyu/bench-check.git
cd bench-check
npm install
npm test
```

### 3. Start the laptop side

```sh
npm run stage
```

The server prints the laptop's Wi-Fi address, for example `glasses link URL: http://192.168.1.20:8787`. Keep it
running for the rest of the demonstration.

### 4. Make the container labels

1. Open http://localhost:8787/print/container-labels.html and print it at 100% scale on sticker paper or card stock.
2. Write the handwritten ID in each box with a fine dark marker: S-101 (amber bottle), S-102 (glass bottle),
   S-207 (yellow beaker) and S-108 (red flask). The flask's QR code says S-102; the mismatch is deliberate and is
   what the AI label check catches.
3. Stick each label on the container drawn above it, code facing out, and place the containers on the bench from
   left to right: 1 amber bottle, 2 glass bottle, 3 yellow beaker, 4 red flask.

### 5. Build the glasses application

```sh
npm run pack -- --link http://<laptop Wi-Fi address>:8787
```

The build id is printed by the packager (`[pack] build <id>`) and stored in `dist/build/glasses/lib/config.js`.
Copy the package to a name that contains it:

```sh
cp dist/bench-check.aix dist/bench-check-<id>.aix
```

### 6. Create the agent in AIUI Studio (first time only)

1. Sign in at https://aiui-global.rokid.com/ and choose New Agent.
2. Fill in Basic Information:
   - Agent Icon: a square image, for example `stage/apple-touch-icon.png`.
   - Agent Name: Bench Check.
   - Version: any version, for example 0.1.0.
   - App Category: Learning.
   - Intent Description: the text of `glasses/AGENTS.md`.
3. Under Permission Dependencies, select Network, Camera and Microphone, and give each a one-line usage text
   (Network: link to the laptop page; Camera: read container labels; Microphone: voice commands).
4. Do not use Submit for Review or Repackage and Save. A debug build does not need either.

### 7. Upload the build

1. Open the Device Debug tab and use Upload AIX package with `dist/bench-check-<id>.aix`.
2. Open the package information button and check that it shows the new file name and the same MD5 as
   `md5 -q dist/bench-check-<id>.aix`.
3. Use a new file name for every upload. Studio serves packages from a CDN that caches by file name, so a
   re-used name can leave the glasses on the previous build.

### 8. Install on the glasses

1. On the phone, with normal Wi-Fi: Hi Rokid > Settings > Developer Options > AIUI > Update glasses resource.
   The application only reports "update command sent to glasses".
2. Wait two to four minutes, then say "Hi Rokid, open Bench Check". If the previous build opens, close the
   application, send the update command again and wait before reopening.

### 9. Open the laptop page

Open http://localhost:8787/stage/ in full screen. When the glasses connect, the tab title changes from
WAITING FOR GLASSES to LIVE FROM GLASSES. Press V to let the laptop speak the voice lines as well (press any key
once first; browsers block sound until then). Press R to start from a clean run.

### 10. Run the demonstration

Hold each container flat, facing the glasses, about 20 cm away, with one container in view, and keep it still
while the glasses read it.

| Step | The wearer | The glasses say |
| --- | --- | --- |
| 1 | Says "bench scan" with no container in hand | "I see four containers. One's ready for Practical 12, three need a closer look." |
| 2 | Says "start run" | "Practical 12 is set. Two reagents today, wells A1 and A2." |
| 3 | Holds container 1 (amber bottle), says "check", then "done" | "Silver nitrate. Three drops into A1." |
| 4 | Holds container 3 (yellow beaker), says "check", then "set aside" | "Stop. That one's for Practical 13. Put it to one side." |
| 5 | Holds container 4 (red flask), says "check", then "set aside" | "Stop. The handwriting doesn't match the label. Put it to one side." |
| 6 | Holds container 1 again, says "check", then "set aside" | "Stop. You've already used this one, in A1." |
| 7 | Holds container 2 (glass bottle), says "check", then nods | "Barium chloride. Two drops into A2." then "That's both wells. Say finish run when you're ready." |
| 8 | Says "finish run" | "Practical 12 is verified. Nice work." |

After step 8, press Q on the laptop to show the run-record QR code; a phone on the same Wi-Fi network opens the
record. If the camera cannot read a label, hold it still and say "check" again, or press Shift and the container's
number (1 to 4) on the laptop. The full runbook, with the lens text for every step, is in
[docs/demo-runbook.md](docs/demo-runbook.md); known problems are in [docs/troubleshooting.md](docs/troubleshooting.md).

### 11. Replay without glasses

Open http://localhost:8787/stage/?mode=sim. Press A to play the whole run automatically, Space to step through it
one action at a time, and R to restart.

### 12. Optional: use your own bench photograph

The bench scan in step 1 uses a prepared photograph. To prepare your own, run `npm run bench -- <photo>` (or
`npm run bench -- --placeholder` for a drawn stand-in), open http://localhost:8787/stage/bench-tool.html, choose
Read codes, check the boxes, Preview and Save, then build and upload the glasses application again (steps 5, 7
and 8).

## Commands

| Command | Purpose |
| --- | --- |
| `npm test` | Synchronise `core/` and run all unit tests. |
| `npm run sync` | Copy `core/` into the glasses application and the laptop page. |
| `npm run stage` | Start the local server for the laptop page, the printable labels and the glasses link. It prints the Wi-Fi address. |
| `npm run preview` | Open the glasses application in the Rokid browser preview. |
| `npm run check` | Synchronise, then run the Rokid static check on the glasses application. |
| `npm run pack -- --link http://<laptop-ip>:8787` | Build `dist/build/glasses` and `dist/bench-check.aix`. Omit `--link` for a build without the laptop link. |
| `npm run labels` | Regenerate the printable labels. |
| `npm run bench -- <photo>` | Prepare a bench photograph (HEIC, JPEG or PNG) for the bench tool. `-- --placeholder` draws a stand-in bench. |
| `npm run sounds` | Regenerate the sound effects. |
| `npm run voice` | Record any missing voice clips. |
| `npm run icons` | Regenerate the browser and home-screen icons from `stage/favicon.svg`. |

## Documentation

| Document | Subject |
| --- | --- |
| `docs/architecture.md` | How the shared core, the glasses application and the laptop page fit together. |
| `docs/scenario-and-rules.md` | The demonstration scenario, the checking rules and the voice commands. |
| `docs/glasses-app.md` | The glasses application and its device capabilities and settings. |
| `docs/stage.md` | The laptop page, the local server, the run record and the bench tool. |
| `docs/build-and-deploy.md` | Building the application and installing it on the glasses. |
| `docs/demo-runbook.md` | Running the live demonstration. |
| `docs/testing.md` | The test suite. |
| `docs/troubleshooting.md` | Known problems and their remedies. |

## Disclaimer

Bench Check is a demonstration. It is not a laboratory safety system, a medical device or a substitute for
supervision, and it must not be relied on to handle real chemicals or samples. All names and data in it are
fictitious. The project is not affiliated with, sponsored by or endorsed by Rokid.

## License

Released under the MIT License. See `LICENSE`. Third-party materials are listed in `THIRD_PARTY_NOTICES.md`.

## Author

[drxyu](https://github.com/drxyu/)
