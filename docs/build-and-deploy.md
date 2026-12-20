# Build and deploy

This document describes how a change in the code reaches the glasses. [Glasses application](glasses-app.md) describes the application itself, and [Troubleshooting](troubleshooting.md) covers problems along the way.

```text
core/ --npm run sync--> glasses/lib/core/ --npm run pack--> dist/build/glasses/ + dist/bench-check.aix
  --> copy to dist/bench-check-<build>.aix --> AIUI Studio upload --> CDN --> phone "Update glasses resource"
  --> glasses fetch the build --> "page | load build <build>" in the glasses log
```

## Prerequisites

- Node.js 20 or later, and `npm install` run once; it installs the `aix` command-line tool from `@yodaos-pkg/aix-cli`.
- The laptop and the glasses on the same Wi-Fi network, with the local server running (`npm run stage`, see [Laptop page and tools](stage.md)) when the build links to the laptop.
- A passing `npm test` (see [Testing](testing.md)).

## Local commands

| Command | Behavior |
| --- | --- |
| `npm run sync` | Runs `tools/sync-core.js`: copies every `core/*.js` into `glasses/lib/core/` and `stage/core/` with a "GENERATED" header, writes the container outlines `glasses/assets/icons/c-*.svg` and, for the laptop page, copies the icons, the QR encoder (`stage/vendor/qrcode.mjs`) and the lens CSS (`stage/core/lens-mirror.css`). Run it after any change in `core/` |
| `npm run check` | Runs the sync, then `npx aix check ./glasses`: Rokid's static check of `app.json`, the page, JavaScript syntax and permission use. Errors exit with status 1; warnings do not |
| `npm run preview` | Runs `npx aix preview ./glasses --dev`: a local browser preview of the page with live reload. It does not sync, so run `npm run sync` first after a change in `core/`. It uses the source `lib/config.js` (`BUILD` is `dev`, no link). Device APIs that a cap needs may be missing in the preview; each cap logs what it could not find |

## npm run pack

`tools/pack-glasses.js` performs these steps in order:

1. Chooses the build id: `--build <id>`, or `MMDD-HHMM` from the laptop's local clock.
2. Normalizes `--link` to an origin (see below) and prints a `WARNING` line if its numeric host is none of the laptop's IPv4 addresses, which usually means that the laptop has changed networks.
3. Runs `tools/sync-core.js`.
4. Deletes `dist/build/` and copies `glasses/` to `dist/build/glasses/`.
5. Writes `dist/build/glasses/lib/config.js` with `BUILD`, `LINK_URL` and `TZ_OFFSET_MIN` (the laptop's time zone offset). The source `glasses/lib/config.js` is not modified.
6. Runs `npx aix check dist/build/glasses`.
7. Runs `npx aix pack dist/build/glasses -o dist/bench-check.aix`, adding `-O` when `--optimize` is given.
8. Prints the package size and exits with status 1 if the package exceeds 2 MiB, the glasses' limit.

| Option | Effect |
| --- | --- |
| `--link http://<laptop LAN ip>:8787` | The laptop link URL built into the package. Omit it for a glasses-only build; the link is then off |
| `--build <id>` | Uses this build id instead of the clock |
| `--optimize` | Also optimizes the JSON, PNG and JPEG files in the package |

Pass options after `--`, for example `npm run pack -- --link http://192.168.1.20:8787`.

`normalizeLinkUrl` accepts only `http` and `https`, and only the server root (no path, query or hash). It refuses addresses that the glasses cannot reach: `localhost`, `*.localhost`, `127.*`, `::1` and `0.0.0.0`. Use the address that the local server prints at startup, in the line `lan: http://<ip>:8787/stage/  (glasses link URL: http://<ip>:8787)`.

Output:

| Path | Contents |
| --- | --- |
| `dist/build/glasses/` | The packed source, with the stamped `lib/config.js` |
| `dist/bench-check.aix` | The package to upload |

The closing hint that the pack tool prints describes importing the `dist/build/glasses` folder in AIUI Studio. The procedure used with the glasses in December 2026 was the `.aix` upload described below.

## Name the upload

Observed in December 2026: AIUI Studio serves uploads from `https://arapp.rokidcdn.com/metis/<file name>`, and the CDN caches by file name. Each upload therefore needs a new file name, which should carry the build id (the commands below are for macOS):

```sh
BUILD=$(sed -n 's/^export const BUILD = "\(.*\)";$/\1/p' dist/build/glasses/lib/config.js)
cp dist/bench-check.aix "dist/bench-check-$BUILD.aix"
md5 -q "dist/bench-check-$BUILD.aix"
stat -f %z "dist/bench-check-$BUILD.aix"
```

If that name has been uploaded before (a repack within the same minute, or a second upload of the same build), add a suffix such as `-r2`.

## Upload in AIUI Studio

1. Open AIUI Studio Global and the agent "Bench Check".
2. Open the Device Debug tab and use "Upload AIX package" with `dist/bench-check-<build>.aix`.
3. Open the package information. It shows the package name, File MD5 and Package Version. The name must match the uploaded file, and File MD5 must equal the output of `md5 -q` for the local file.
4. Do not use "Submit for Review" or "Repackage and Save" for a debug build.

## Check the CDN

```sh
curl -sI https://arapp.rokidcdn.com/metis/bench-check-<build>.aix
```

The response should have status `200` and a `content-length` equal to the local file size reported by `stat -f %z`.

## Send the build to the glasses

1. On the phone, connected to normal Wi-Fi, open Hi Rokid > Settings > Developer Options > AIUI > Update glasses resource.
2. Wait about two to four minutes before opening the application on the glasses.

Observed on the device in December 2026: the phone reports only "update command sent to glasses" and does not confirm the download; the glasses take about two to four minutes to fetch the build; opening the application earlier loads the previous build; and the command sometimes has to be sent again.

## Confirm the build

The build actually running is known only from the glasses log. When the application opens, it logs `page | load build <id> ink <version>`, followed by `settings | {...}` with the effective switches. Log lines reach the laptop inside the link snapshots (`snapshot.logs`, the last 40 lines) on the local server's `GET /link/stream`. This requires a build packed with `--link` and a running local server:

```sh
curl -sN http://localhost:8787/link/stream | grep --line-buffered -oE '"tag":"(page|settings)","text":"[^}]*'
```

The local server sends the latest snapshot as soon as the stream opens. The load line leaves the 40-line window as newer lines arrive, so read it immediately after opening the application. If the id is not the new one, see [Glasses still on the old build](troubleshooting.md#glasses-still-on-the-old-build).

## Checklist

1. Run `npm test`.
2. Run `npm run pack -- --link http://<laptop LAN ip>:8787` and confirm that there is no `WARNING` line and no size failure. Note the build id from the `[pack] build <id>, ...` line.
3. Copy the package to a name never uploaded before: `cp dist/bench-check.aix dist/bench-check-<build>.aix`.
4. Record `md5 -q` and `stat -f %z` of that file.
5. In AIUI Studio, open Bench Check > Device Debug > Upload AIX package.
6. In the package information, confirm the same name and File MD5. Do not use Submit for Review or Repackage and Save.
7. Run `curl -sI` on the CDN URL and confirm status `200` and the same `content-length`.
8. On the phone, on normal Wi-Fi, send Update glasses resource.
9. Wait two to four minutes, then open the application on the glasses.
10. Confirm that the glasses log shows `page | load build <build>` and the expected `settings | {...}` line.
11. Confirm that the laptop page at http://localhost:8787/stage/ shows LIVE FROM GLASSES.
