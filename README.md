# Stintlab

Stintlab compares iRacing test stints across cars. Load the telemetry files (`.ibt`) from your test runs and it shows you which car is fastest over a whole stint, not only over one lap. It also runs a simple race simulation for sprint and endurance events.

Stintlab comes in two versions that run the same analysis page:

| | Web | Desktop |
|---|---|---|
| Where | [timshi97.github.io/stintlab](https://timshi97.github.io/stintlab/) | Windows app (`Stintlab.exe`) |
| Source | [`web/`](web/) | [`desktop/`](desktop/) |
| Loading files | Drag and drop, or pick files | Also a telemetry library that lists every `.ibt` in your iRacing telemetry folder |
| Internet | Needed to open the page | Not needed |

Files are only read on your own device and are never uploaded. The interface is in German and English.

## Features

- **Up to 25 `.ibt` files at once.** Give each run a free name, such as "Cadillac setup B".
- **Lap filtering by fixed rules.** Removes in- and outlaps, the first flying lap, laps with incidents or off-tracks, and outliers slower than the median plus a threshold you set. You can also drop laps that are too fast.
- **Comparability check.** Compares weather and track conditions between files so you only compare like with like.
- **Pace and consistency.** Lap times over the stint with a trend line, the fastest lap, a theoretical best lap from 20 mini sectors, and tyre degradation per stint lap.
- **Strengths and weaknesses.** Finds the corners automatically and shows apex speed and time lost per corner for each car. Also shows top speed.
- **Fuel and race plan.** Simulates sprint and endurance events using your race length, pit lane loss, and each car's tank size and refuel rate.
- **Recommendation first.** The result is at the top of the page, and every analysis step below it can be expanded.
- **Sessions and reports.** Save a session as `.json` and load it again later, or export a PDF report. Settings are remembered.

## Usage

1. Drive test stints in iRacing with each car or setup you want to compare.
2. End each stint in the pit stall, because iRacing only measures tyre wear there.
3. Open the web version, or start the desktop app.
4. Load the `.ibt` files from your iRacing telemetry folder (usually `Documents\iRacing\telemetry`).
5. Set the event and filter options, then read the recommendation.

## Repository layout

| Path | Contents |
|---|---|
| `web/` | The page shared by both versions: `index.html` (no build step), the bundled font (`fonts/`) and jsPDF (`lib/`). Pushes to `main` that change `web/` publish it to GitHub Pages. |
| `desktop/` | The Windows app: WinForms + WebView2 (.NET 10). It embeds the page from `web/` at build time and adds only the desktop parts (host bridge, telemetry library). See [`desktop/README.md`](desktop/README.md). |
| `.github/workflows/pages.yml` | Deploys `web/` to GitHub Pages. |

## Tech

- **Web:** plain HTML, CSS and JavaScript, with the Schibsted Grotesk font and [jsPDF](https://github.com/parallax/jsPDF) + jsPDF-AutoTable bundled, so it loads nothing from other sites.
- **Desktop:** .NET 10 WinForms hosting the same page in Microsoft Edge WebView2.
