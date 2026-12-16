# Stintlab

Stintlab compares iRacing test stints across cars. Load the telemetry files (`.ibt`) from your test runs and it shows you which car is fastest over a whole stint, not only over one lap. It also runs a simple race simulation for sprint and endurance events.

Stintlab is a single HTML page. Your files are read in your browser and are never uploaded. The interface is in German and English.

## Features

- **Up to 25 `.ibt` files at once.** Drag them onto the page or pick them by tapping. Give each run a free name, such as "Cadillac setup B".
- **Lap filtering by fixed rules.** Removes in- and outlaps, the first flying lap, laps with incidents or off-tracks, and outliers slower than the median plus a threshold you set. You can also drop laps that are too fast.
- **Comparability check.** Compares weather and track conditions between files so you only compare like with like.
- **Pace and consistency.** Lap times over the stint with a trend line, the fastest lap, a theoretical best lap from 20 mini sectors, and tyre degradation per stint lap.
- **Strengths and weaknesses.** Finds the corners automatically and shows apex speed and time lost per corner for each car. Also shows top speed.
- **Fuel and race plan.** Simulates sprint and endurance events using your race length, pit lane loss, and each car's tank size and refuel rate.
- **Recommendation first.** The result is at the top of the page, and every analysis step below it can be expanded.
- **Sessions and reports.** Save a session as `.json` and load it again later, or export a PDF report. Settings are remembered in your browser.

## Usage

Open the [live site](https://timshi97.github.io/stintlab-web/) once GitHub Pages is turned on, or open `index.html` directly in a modern browser. Then:

1. Drive test stints in iRacing with each car or setup you want to compare.
2. End each stint in the pit stall, because iRacing only measures tyre wear there.
3. Drop the `.ibt` files from your iRacing telemetry folder onto the page.
4. Set the event and filter options, then read the recommendation.

## Tech

Plain HTML, CSS and JavaScript in one file, with no build step. It loads the Schibsted Grotesk font from Google Fonts and [jsPDF](https://github.com/parallax/jsPDF) with jsPDF-AutoTable from cdnjs for the PDF export.
