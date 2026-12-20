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

## Quick start

```sh
npm install
npm test
npm run stage
```

The laptop page is then available at http://localhost:8787/stage/ and the simulation at
http://localhost:8787/stage/?mode=sim. Instructions for building the glasses application and installing it on the
glasses are in `docs/build-and-deploy.md`.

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

drxyu
