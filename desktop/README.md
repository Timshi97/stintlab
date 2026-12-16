# Stintlab Desktop

Windows desktop version of Stintlab: the same page as the web version ([`../web/`](../web/)), plus a
**telemetry library** that lists the `.ibt` files of your iRacing telemetry folder.

## Features (beyond the web version)

- **Telemetry folder**: defaults to `Documents\iRacing\telemetry`. Change it with *Ordner ändern …*;
  the choice is stored in `%APPDATA%\Stintlab\config.json`.
- **File list**: car, track, recording time, duration and size for every `.ibt` in the folder, read from
  the file header only, so even hundreds of files list in about a second. Grouped by car, the car classes in
  the order GTP, GT3, GT4, others; newest first within a car. Each car is a collapsible group, all collapsed
  at start; while a text filter is typed every group is open. A text filter and a track filter. New
  recordings show up automatically (folder watcher).
- **Multi-select**: click, Shift+click for a range, a car's heading checkbox for all its files, header checkbox for everything visible;
  *n Dateien laden* loads them. Double-click loads one file at once. Files that are already loaded are tagged.
- **Files from anywhere**: *Datei von woanders …*, clicking the drop zone, or drag & drop of `.ibt`/`.json`
  anywhere on the window. Files passed on the command line ("Open with") are loaded at startup.
- Once files are loaded, the library opens as a dialog (*Telemetrie-Ordner* button, *Weitere Dateien*, Ctrl+O).
- PDF report and session export use native save dialogs. Everything works offline.

## How the page is shared

There is one page: `../web/index.html`, with its font (`../web/fonts`) and jsPDF (`../web/lib`). The build
embeds `../web` and this folder's `wwwroot` into the exe, and the app serves both from `https://app.stintlab/`.
So a change to the web version is in the next desktop build, with nothing to copy.

The page adds the desktop parts only when it is served by the app:

- In `<head>`, if the origin is `https://app.stintlab`, it loads `desktop.css` and `bridge.js` (which defines `window.desktop`).
- At the end of `<body>`, if `window.desktop` exists, it loads `desktop.js`. Otherwise (browser) it registers
  the offline service worker `sw.js`, which the app doesn't need because every file is embedded.
- `desktop.js` takes language, formatting and DOM helpers from `../web/shared.js` (`window.SLShared`), the same
  file the page uses. Don't copy helpers into `desktop.js`; add them to `shared.js`.
- `window.SL` exposes what `desktop.js` needs (`loadFiles`, `render`, `files`, `isLoaded`, …) and two hooks it fills in:
  `SL.openLibrary` (the *Dateien laden* button) and `SL.onRender` (called after every render). `SL.ready` resolves
  once the stored session is restored; files passed on the command line are added after it.
- Downloads use `window.desktop.downloads` (native save dialog) when it exists.

Desktop-only wording (the drop-zone hint) is set in `desktop.js`. Keep everything else in the shared page.

## Build & run

To just use the app, [download `Stintlab.exe`](https://github.com/Timshi97/stintlab/releases/latest/download/Stintlab.exe).
Releases are built by `.github/workflows/release.yml` when a `v*` tag is pushed (see the main README).

Building it yourself requires the .NET 10 SDK. The target PC needs the WebView2 runtime (included in Windows 11).

```powershell
dotnet run                 # debug build (DevTools enabled)
.\publish.ps1              # dist\Stintlab.exe – single self-contained file (~48 MB)
.\publish.ps1 -FrameworkDependent   # small exe, needs the .NET 10 Desktop Runtime
.\publish.ps1 -Version 1.2.0        # set the version shown in the file properties and the app
```

For UI work without rebuilding, serve the page from disk (reload with F5):

```powershell
$env:STINTLAB_WWWROOT = "wwwroot;..\web"   # folders separated by ';', the first that has a file wins
dotnet run
```

`STINTLAB_DEVTOOLS=1` enables DevTools in release builds.

## Layout

| Path | Purpose |
|---|---|
| `src/MainForm.cs` | WebView2 host: serves the embedded UI at `https://app.stintlab/`, streams telemetry files from `/__file`, handles page ↔ host messages, folder watcher, window state |
| `src/IbtHeader.cs` | Reads car/track/date/duration from the `.ibt` header + session string (cached) |
| `src/AppConfig.cs` | Settings (telemetry folder, last save folder, window position) |
| `wwwroot/bridge.js` | JS side of the host bridge (`window.desktop`) |
| `wwwroot/desktop.js`, `desktop.css` | Telemetry library UI |
| `../web/` | The shared page, font and jsPDF (embedded at build time) |

The analysis settings and profiles stay in the page's `localStorage` (WebView2 profile in
`%LOCALAPPDATA%\Stintlab\WebView2`). The page only receives files from the telemetry folder, files you pick or
drop, and command-line files. Other paths are refused.
