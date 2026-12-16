# Stintlab – notes for coding agents (Codex, Claude Code, …)

This file is the one place for agent instructions. Codex reads it directly; `CLAUDE.md` only imports it
(`@AGENTS.md`). Add new rules here, not to `CLAUDE.md`.

Stintlab compares iRacing test stints (`.ibt` telemetry) across cars and recommends one for an event of
any length (sprint to 24 h). Two versions run the **same page**: the web version (`web/`, GitHub Pages) and
the Windows desktop app (`desktop/`, WinForms + WebView2, embeds `web/` at build time).
See `README.md` and `desktop/README.md`.

## Every feature for web AND desktop

A new feature must work in both the web version and the desktop app, unless that is technically
impossible. Build it in the shared page (`web/`) so both get it automatically. Only what genuinely needs
the native host (e.g. reading the telemetry folder, native dialogs) goes into `desktop/`. If a feature
can't exist in one version, say so to the user, explain why, and note it in the README's web/desktop table.

## Open both versions for review when done

After finishing a feature or fix, open the web version and the desktop app yourself and leave them
running, so the developer can review the change right away. Then say what changed and where to look.

- **Web:** serve `web/` with a local web server and open it in the browser, e.g. from `web/`:
  `python -m http.server 8000` or `npx serve -l 8000`, then `http://localhost:8000/`. Use `localhost`,
  not `file://`: the service worker and the parsing worker need a web origin. If an older version shows,
  reload without cache (Ctrl+F5), since the service worker caches files.
- **Desktop:** run the app from the current sources (needs the .NET 10 SDK), from `desktop/`:
  `$env:STINTLAB_WWWROOT = "wwwroot;..\web"; dotnet run`. It then serves the page from disk instead
  of the embedded copy, so changes in `web/` show up with F5.
- If one of them can't be opened (missing tool, no display, …), say so instead of skipping it silently.

## Shared code – never copy and paste

If code is needed in more than one place, write it once in a shared place and use it from there.
Don't copy a function, a formula or a block of markup into a second spot.

- **`web/shared.js`** (`window.SLShared`): helpers used by more than one file – language (`TX`, `TR`, `LOC`,
  `lang`/`setLang`), formatting (`nf`, `lt`, `fuelLap`, `mb`, `dateStamp`), car classes for grouping lists
  (`carClass`, `className`, `carOrder`: GTP, GT3, GT4, others), `esc`, `$`, `VERSION`.
  No page state and no analysis logic in it.
- **`web/core.js`** (`window.SLCore`): the analysis, with no DOM – `.ibt` parsing, laps, `analyze`, metrics,
  corners, race model (`lapAt`, `raceForLaps`, `raceSim`) and the recommendation (`decide`). Used by the page,
  by the background parsing worker (built in `index.html` from the text of `shared.js` + `core.js`) and by
  the tests. New analysis or calculation code goes here, not into `index.html`.
- **Inside `web/index.html`** (UI only): a helper needed by several parts of the page is defined once
  (e.g. `swatch`, `tankFor`/`rateFor`, `eventName`/`durText`/`eventLabel`, `saveDownload`, `traceCars`,
  `gapText`/`lapsText`/`stopsText`). The PDF export reuses the page's definitions: `cmpModel()` builds the
  rows of the "Cars compared" table for step 4 and the PDF, `planCols()` the race plan for both, `tyreRows()`
  the tyre values for step 6 and the PDF, and the charts draw into any SVG at a given width.
- **Sessions**: `sessionData()` is the one session format, for the exported `.json` and for the copy stored
  automatically in IndexedDB (`importSession()` reads both).
- **Page ↔ desktop**: what `desktop.js` needs from the page goes through `window.SL` (e.g. `SL.isLoaded`),
  not through a copy of the page's logic.
- **C# ↔ JS**: `desktop/src/IbtHeader.cs` necessarily mirrors the page's session-string lookups (`yGet`,
  car detection in `parseYaml`) for the file list. When one changes, change the other.
- A new file the page loads goes into `FILES` in `web/sw.js`; a script of the page also into `CODE` there
  (network-first, so page and scripts never come from different versions).

## Tests

- `tests/core.test.js` covers `core.js` and `shared.js`; `tests/ibt-fixture.js` builds a synthetic `.ibt`.
  Never commit real telemetry: it contains the driver's name and iRacing ID.
- Run with `node --test tests/*.test.js`, or open `tests/run.html` from a local web server (same tests,
  small stand-ins for `node:test`/`node:assert`). CI runs them before every deploy and release.
- Add or update tests when changing `core.js` or `shared.js`.

## Conventions

- No build step, no dependencies besides the bundled font and jsPDF. Plain HTML/CSS/JS.
- All UI text is bilingual: `TX('Deutsch', 'English')` in code, `data-en="…"` / `data-en-aria="…"` in markup.
- Fuel per lap is always shown as litres with the share of the full tank in brackets: use `fuelLap(l, tank)`.
- The tank of a car is the event setting (`tankFor(car)`), not the value from the `.ibt` file.
- Events have any length; don't label or limit them as "sprint" or "endurance".
- `VERSION` comes from the placeholder `__STINTLAB_VERSION__` in `shared.js`, replaced by the workflows
  (web: date + commit, desktop: tag). Locally it shows `dev`.
- Settings live in `localStorage` under `gtpwahl.*` keys; keep them compatible. The automatically stored
  session is in IndexedDB (database `stintlab`, store `session`, key `auto`): it is several MB, too big for
  `localStorage`.
