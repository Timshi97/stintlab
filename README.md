# Stintlab

Stintlab compares iRacing test stints across cars. Load the telemetry files (`.ibt`) from your test runs and it shows you which car is fastest over a whole stint, not only over one lap. It also simulates the race you are preparing for, at any length from a short sprint to a 24-hour race, and recommends the car that is ahead at the flag.

Stintlab comes in two versions: a **web version** at [timshi97.github.io/stintlab](https://timshi97.github.io/stintlab/) and a **Windows desktop app**. Both run the same page, so the analysis and results are identical. Both work offline, read your files only on your own device and never upload them. The interface is in German and English.

## Web or desktop?

The desktop app adds a telemetry library and native Windows dialogs. Everything else is the same.

| | Web | Desktop |
|---|---|---|
| **Analysis, results, PDF report** | Same | Same |
| **Runs on** | Any modern browser, on any system | Windows 10/11 with the WebView2 runtime (part of Windows 11) |
| **Getting it** | Open the link. Chrome and Edge can also install it as an app. | [Download `Stintlab.exe`](https://github.com/Timshi97/stintlab/releases/latest/download/Stintlab.exe): one file of about 48 MB, nothing to install |
| **Offline** | Yes, after the first visit: a service worker keeps the page, font and PDF library | Yes, always: everything is built into the `.exe` |
| **Updates** | Automatic, the next time you open it online | Download the new `.exe` from [Releases](https://github.com/Timshi97/stintlab/releases) |
| **Loading files** | Drag and drop onto the drop zone, or pick files | The same, plus drag and drop anywhere on the window |
| **Telemetry library** | – | Lists every `.ibt` in your iRacing telemetry folder with car, track, recording time, duration and size, grouped by car in collapsible groups (GTP, GT3, GT4, others). Filter by text or track, select several or all files of a car, load with one click. New recordings appear automatically. |
| **Open with / command line** | – | `.ibt` and session files passed to `Stintlab.exe` load at startup |
| **Keyboard** | – | Ctrl+O opens the library |
| **Saving PDF and sessions** | Browser download, usually to the Downloads folder | Windows Save dialog that remembers the last folder |
| **Automatic session storage** | In the browser's storage (IndexedDB, per browser and device) | In `%LOCALAPPDATA%\Stintlab\WebView2` |
| **Where settings live** | In the browser (per browser and device) | `%LOCALAPPDATA%\Stintlab\WebView2` (analysis settings) and `%APPDATA%\Stintlab\config.json` (folder, window position) |
| **Which files it can read** | Only files you pick or drop | `.ibt` files in the telemetry folder, plus files you pick, drop or pass on the command line |

Choose **web** to try Stintlab, to use it on another computer, or when you can't install software. Choose **desktop** when you test often: the library saves hunting through the telemetry folder for the right files.

## Download

**[Stintlab.exe for Windows](https://github.com/Timshi97/stintlab/releases/latest/download/Stintlab.exe)** (latest version; older ones are under [Releases](https://github.com/Timshi97/stintlab/releases))

- Save it anywhere and double-click it. It needs no installation and no .NET.
- It needs the Microsoft Edge WebView2 runtime. Windows 11 has it, and on Windows 10 it usually comes with Edge.
- The `.exe` isn't code-signed, so Windows may show "Windows protected your PC" the first time. Click **More info**, then **Run anyway**.

## Features

- **Up to 25 `.ibt` files at once.** Give each run a free name, such as "Cadillac setup B". The setup name is read from the file and shown in brackets after the name; you can change it.
- **Your own assessment.** Rank the sessions by how well the car drove and add a comment to each. Both appear in the comparison table, in the recommendation and in the PDF report.
- **Lap filtering by fixed rules.** Removes in- and outlaps, the first flying lap, laps with incidents or off-tracks, and outliers slower than the median plus a threshold you set. You can also drop laps that are too fast.
- **Comparability check.** Compares weather and track conditions between files so you only compare like with like.
- **Pace and consistency.** Lap times over the stint with a trend line, the fastest lap, a theoretical best lap from 20 mini sectors, and tyre degradation per stint lap.
- **Tyres compared.** For every car: carcass temperature across the tread (left, middle, right) and hot pressure per tyre, tyre temperature or pressure over the stint, and wear per lap per tyre.
- **Strengths and weaknesses.** Finds the corners automatically and shows apex speed and time lost per corner for each car. Also shows top speed.
- **Race simulation, any length.** Enter the race length in minutes (e.g. 45, 160 or 1440 for 24 h), the pit lane loss, a fuel reserve in laps, and each car's tank size and refuel rate. Stintlab plans the stops, the fuel and the total time in the pits for every car.
- **Recommendation by time at the flag.** All cars are compared over the same number of laps, using the lap times over the stint as driven in the test (tyre wear, car getting lighter) and the time lost in the pits. If the gap is smaller than the measurement uncertainty of the test laps, the car you ranked best for driveability is recommended (if all of those cars are ranked), then the more consistent one.
- **Recommendation first.** The result is at the top of the page, and every analysis step below it can be expanded.
- **Sessions and reports.** The current session is stored automatically and comes back the next time you open Stintlab; *Gespeicherte Session löschen* deletes it. You can also save a session as `.json` and load it again later, or export a PDF report. Settings are remembered. The version is shown next to the title and in the PDF footer.

## Usage

1. Drive test stints in iRacing with each car or setup you want to compare.
2. End each stint in the pit stall, because iRacing only measures tyre wear there.
3. Open the [web version](https://timshi97.github.io/stintlab/), or start `Stintlab.exe`.
4. Load the `.ibt` files from your iRacing telemetry folder (usually `Documents\iRacing\telemetry`).
5. Set the event and filter options, then read the recommendation.

## Repository layout

| Path | Contents |
|---|---|
| `web/` | The page shared by both versions: `index.html` (no build step), the bundled font (`fonts/`) and jsPDF (`lib/`). Pushes to `main` that change `web/` publish it to GitHub Pages. |
| `web/shared.js` | Helpers used in more than one place (language, number and lap-time formatting, fuel per lap, file names, version). Loaded first by the page and also used by the desktop library. |
| `web/core.js` | The analysis without any page code: reading `.ibt` files, lap filtering, metrics, corner analysis, race model and recommendation. Used by the page, by the background worker that reads files, and by the tests. |
| `tests/` | Tests for `core.js` and `shared.js` with a synthetic `.ibt` file built in code (no real telemetry in the repository). Run `node --test tests/*.test.js`, or open `tests/run.html` from a local web server. They run in CI before every deploy and release. |
| `web/sw.js`, `web/manifest.webmanifest` | Web version only: offline cache and app install. If the page starts using a new file, add it to `FILES` in `sw.js`; scripts of the page also go into `CODE` there. |
| `desktop/` | The Windows app: WinForms + WebView2 (.NET 10). It embeds the page from `web/` at build time and adds only the desktop parts (host bridge, telemetry library). See [`desktop/README.md`](desktop/README.md). |
| `.github/workflows/pages.yml` | Runs the tests, then deploys `web/` to GitHub Pages (tests only for pull requests). |
| `.github/workflows/release.yml` | Runs the tests, builds `Stintlab.exe` and publishes it as a GitHub Release when a version tag is pushed. |

## Releasing a new desktop version

Push a tag that starts with `v`. The workflow builds `Stintlab.exe` with that version number and publishes it under [Releases](https://github.com/Timshi97/stintlab/releases), and the download link above then points to it.

```powershell
git tag v1.1.0
git push origin v1.1.0
```

The web version needs no release: every push to `main` that changes `web/` publishes it.

## Tech

- **Web:** plain HTML, CSS and JavaScript, with the Schibsted Grotesk font and [jsPDF](https://github.com/parallax/jsPDF) + jsPDF-AutoTable bundled, so it loads nothing from other sites. A service worker caches these files for offline use. Telemetry files are read in a background worker, so the page stays responsive with large files.
- **Desktop:** .NET 10 WinForms hosting the same page in Microsoft Edge WebView2.
