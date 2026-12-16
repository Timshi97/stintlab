# Stintlab Desktop

Windows desktop version of Stintlab ([`../web/index.html`](../web/index.html)): the same analysis,
plus a **telemetry library** that lists the `.ibt` files of your iRacing telemetry folder.

## Features (beyond the web version)

- **Telemetry folder**: defaults to `Documents\iRacing\telemetry`. Change it with *Ordner ändern …*;
  the choice is stored in `%APPDATA%\Stintlab\config.json`.
- **File list**: car, track, recording time, duration and size for every `.ibt` in the folder, read from
  the file header only, so even hundreds of files list in about a second. Newest first, with a text filter
  and a track filter. New recordings show up automatically (folder watcher).
- **Multi-select**: click, Shift+click for a range, header checkbox for everything visible;
  *n Dateien laden* loads them. Double-click loads one file at once. Files that are already loaded are tagged.
- **Files from anywhere**: *Datei von woanders …*, clicking the drop zone, or drag & drop of `.ibt`/`.json`
  anywhere on the window. Files passed on the command line ("Open with") are loaded at startup.
- Once files are loaded, the library opens as a dialog (*Telemetrie-Ordner* button, *Weitere Dateien*, Ctrl+O).
- PDF report and session export use native save dialogs; jsPDF and the font are bundled, so everything works offline.

## Build & run

Requires the .NET 10 SDK. The target PC needs the WebView2 runtime (included in Windows 11).

```powershell
dotnet run                 # debug build (DevTools enabled)
.\publish.ps1              # dist\Stintlab.exe – single self-contained file (~48 MB)
.\publish.ps1 -FrameworkDependent   # small exe, needs the .NET 10 Desktop Runtime
```

For UI work without rebuilding, set `STINTLAB_WWWROOT` to the `wwwroot` folder: the app then serves the
page from disk (reload with F5). `STINTLAB_DEVTOOLS=1` enables DevTools in release builds.

## Layout

| Path | Purpose |
|---|---|
| `src/MainForm.cs` | WebView2 host: serves the embedded UI at `https://app.stintlab/`, streams telemetry files from `/__file`, handles page ↔ host messages, folder watcher, window state |
| `src/IbtHeader.cs` | Reads car/track/date/duration from the `.ibt` header + session string (cached) |
| `src/AppConfig.cs` | Settings (telemetry folder, last save folder, window position) |
| `wwwroot/index.html` | The web app, with small patches marked `[desktop]` |
| `wwwroot/bridge.js` | JS side of the host bridge (`window.desktop`) |
| `wwwroot/desktop.js`, `desktop.css` | Telemetry library UI |
| `wwwroot/lib`, `wwwroot/fonts` | jsPDF, jspdf-autotable, Schibsted Grotesk (bundled for offline use) |

The analysis settings and profiles stay in the page's `localStorage` (WebView2 profile in
`%LOCALAPPDATA%\Stintlab\WebView2`). The page only receives files from the telemetry folder, files you pick or
drop, and command-line files. Other paths are refused.

## Updating from the web version

Copy the new `../web/index.html` over `wwwroot/index.html` and re-apply the patches marked `[desktop]`
(search for that string in the current file first):

1. `<head>`: local `fonts/fonts.css`, `desktop.css`, `bridge.js` instead of Google Fonts
2. `parseYaml`: driver-list lookup fix (see below)
3. `bLoad` click → `SL.openLibrary()`
4. `render()`: `queueMicrotask(() => window.SL?.onRender?.())`
5. `exportPdf`: `lib/…` instead of the CDN URLs
6. end of script: `dl = window.desktop?.downloads` and `window.SL = {…}`; `<script src="desktop.js">` before `</body>`
7. texts: drop-zone hint and "read locally" note

**Bug fix that also applies to the web version:** `parseYaml` searched for `'Drivers:'`, which first matches
`MinDrivers:` in WeekendInfo. Session results (`ResultsFastestLap`) contain `- CarIdx:` entries too, so in
sessions with results the car came out as "Unbekanntes Auto" (63 of 465 files in the test folder).
The desktop version searches inside `DriverInfo:` and only accepts an entry that has a car name.
