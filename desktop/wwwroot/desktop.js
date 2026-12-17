// Stintlab Desktop – telemetry library.
// Lists the .ibt files of the configured telemetry folder (default Documents\iRacing\telemetry),
// lets the user (multi-)select and load them. Files from anywhere else come in through the
// drop zone, drag & drop onto the window or the "file from elsewhere" button.
(() => {
  const D = window.desktop, SL = window.SL;
  if (!D || !SL) return; // plain browser: web version behaviour only
  // language, formatting and DOM helpers are shared with the page (web/shared.js)
  const { $, TX, LOC, esc, mb, carClass, className, carOrder } = window.SLShared;

  const st = { dir: '', exists: true, listed: false, files: [], sel: new Set(), open: new Set(), q: '', track: '', anchor: null, busy: false };
  let byPath = new Map();

  // ---------- DOM ----------
  $('drop').insertAdjacentHTML('beforebegin', `
<section id="lib" aria-label="Telemetrie-Ordner" data-en-aria="Telemetry folder">
 <div class="lib-head">
  <div class="lib-title"><b data-en="Telemetry folder">Telemetrie-Ordner</b><span id="libDir" class="lib-path"></span></div>
  <div class="lib-acts">
   <button id="libChoose" class="sm" data-en="Change folder …">Ordner ändern …</button>
   <button id="libOpen" class="sm" data-en="Open in Explorer">Im Explorer öffnen</button>
   <button id="libRefresh" class="sm" data-en="Refresh">Aktualisieren</button>
   <button id="libClose" class="sm" data-en="Close">Schließen</button>
  </div>
 </div>
 <div class="lib-tools">
  <input id="libQ" type="search" autocomplete="off" aria-label="Dateien filtern" data-en-aria="Filter files">
  <select id="libTrack" aria-label="Strecke" data-en-aria="Track"></select>
  <span id="libCount" class="lib-count"></span>
 </div>
 <div class="lib-list" id="libList">
  <table>
   <thead><tr><th class="c"><input id="libAll" type="checkbox" aria-label="Alle sichtbaren auswählen" data-en-aria="Select all visible"></th><th data-en="File">Datei</th><th data-en="Track">Strecke</th><th data-en="Recorded">Aufnahme</th><th class="r" data-en="Duration">Dauer</th><th class="r" data-en="Size">Größe</th></tr></thead>
   <tbody id="libBody"></tbody>
  </table>
 </div>
 <div class="lib-foot">
  <button id="libOther" class="sm" data-en="Add file from elsewhere …">Datei von woanders …</button>
  <span id="libHint" class="lib-hint"></span>
  <button id="libLoad" class="primary"></button>
 </div>
</section>`);
  $('bPdf').insertAdjacentHTML('beforebegin', '<button id="bLib" data-en="Telemetry folder">Telemetrie-Ordner</button>');
  document.body.insertAdjacentHTML('beforeend', '<dialog id="libDlg"></dialog>');
  const lib = $('lib'), dlg = $('libDlg');
  // the drop zone is the way to files outside the telemetry folder (applied by SL.applyLang below)
  Object.assign($('drop').querySelector('small').dataset, {
    de: 'oder klicken für eine Datei von woanders · bis 25 · auch Session (.json)',
    en: 'or click to pick a file from anywhere · up to 25 · also session (.json)'
  });

  // ---------- formatting ----------
  const fmtDate = ms => ms ? new Date(ms).toLocaleString(LOC(), { dateStyle: 'medium', timeStyle: 'short' }) : '–';
  const fmtDur = s => {
    if (!(s > 0)) return '–';
    s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0');
  };
  const trackKey = f => f.track ? f.track + (f.trackCfg ? ' – ' + f.trackCfg : '') : '';
  // the page decides what counts as loaded (file name + size)
  const isLoaded = f => SL.isLoaded(f.name, f.size);
  // loaded by an older Stintlab: can be loaded again, and that does not take one of the MAXF places
  const isStale = f => SL.isStale(f.name, f.size);
  const isBad = f => f.error === 'format' || f.error === 'short';
  const isLive = f => Date.now() - f.mtime < 20000;
  const selectable = f => !isLoaded(f) && !isBad(f);
  const libVisible = () => document.body.classList.contains('empty') || dlg.open;

  // files that pass the filter, in display order: grouped by car, car classes GTP, GT3, GT4, other,
  // files without a known car last. Within a car the newest first (the order the host lists them in).
  const carOf = f => f.car || '';
  function visible() {
    const words = st.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return st.files.filter(f => (!st.track || trackKey(f) === st.track) &&
      words.every(w => ((f.car || '') + ' ' + trackKey(f) + ' ' + f.name).toLowerCase().includes(w)))
      .sort((a, b) => !carOf(a) - !carOf(b) || carOrder(carOf(a), carOf(b)));
  }

  // ---------- render ----------
  const emptyRow = t => `<tr class="lib-empty"><td colspan="6">${esc(t)}</td></tr>`;
  function rowHTML(f) {
    const loaded = isLoaded(f), bad = isBad(f), sel = st.sel.has(f.path);
    const cls = [loaded && 'loaded', bad && 'bad', sel && 'sel'].filter(Boolean).join(' ');
    const tag = loaded ? `<span class="tag done">${TX('geladen', 'loaded')}</span>`
      : isStale(f) ? `<span class="tag">${TX('neu einlesen', 'read again')}</span>`
      : bad ? `<span class="tag">${TX('keine Telemetrie', 'not telemetry')}</span>`
      : isLive(f) ? `<span class="tag live">${TX('wird geschrieben', 'being written')}</span>` : '';
    return `<tr data-p="${esc(f.path)}" class="${cls}" title="${esc(f.path)}">` +
      `<td class="c"><input type="checkbox"${sel ? ' checked' : ''}${loaded || bad ? ' disabled' : ''} aria-label="${esc((f.car || f.name) + ' ' + fmtDate(f.date || f.mtime))}"></td>` +
      `<td class="fn">${esc(f.name)}${tag}</td>` +
      `<td>${esc(trackKey(f) || '–')}</td>` +
      `<td>${fmtDate(f.date || f.mtime)}</td>` +
      `<td class="r num">${fmtDur(f.duration)}</td>` +
      `<td class="r num">${mb(f.size)}</td></tr>`;
  }

  // Car groups are expanders, all collapsed when the app starts (st.open: the cars opened by hand).
  // While a text filter is typed every group is open, so the matches show. Files without a car are never folded.
  const isOpen = car => !car || !!st.q.trim() || st.open.has(car);
  // the files whose rows are shown (visible() minus collapsed groups): the order Shift+click ranges follow
  const shown = (vis = visible()) => vis.filter(f => isOpen(carOf(f)));

  // the visible files under a heading per car class (GTP, GT3, GT4, other) and per car;
  // a car heading opens and closes its files, its checkbox selects every file of that car that can be loaded
  function groupedHTML(vis) {
    let out = '', cls = null;
    for (let i = 0; i < vis.length;) {
      const car = carOf(vis[i]), k = car ? carClass(car) : 4, open = isOpen(car);
      let j = i; while (j < vis.length && carOf(vis[j]) === car) j++;
      const fs = vis.slice(i, j);
      if (k !== cls) { cls = k; out += `<tr class="lib-cls"><td colspan="6">${esc(k < 4 ? className(k) : TX('Auto unbekannt', 'Car unknown'))}</td></tr>`; }
      if (car) out += `<tr class="lib-grp${open ? ' open' : ''}" data-car="${esc(car)}"><td class="c"><input type="checkbox" aria-label="${esc(TX('Alle Dateien von ' + car + ' auswählen', 'Select all files of ' + car))}"></td>` +
        `<td colspan="5"><button type="button" class="lib-tg" aria-expanded="${open}"><b>${esc(car)}</b></button><span class="lib-n">${fs.length} ${TX(fs.length === 1 ? 'Datei' : 'Dateien', fs.length === 1 ? 'file' : 'files')}</span><span class="lib-n lib-s"></span></td></tr>`;
      if (open) out += fs.map(rowHTML).join('');
      i = j;
    }
    return out;
  }
  // car headings: checkbox on, off or partly, and how many of its files are selected (after a render or a selection change)
  function syncGroups(vis) {
    for (const tr of $('libBody').querySelectorAll('tr.lib-grp')) {
      const sv = vis.filter(f => carOf(f) === tr.dataset.car && selectable(f)), n = sv.filter(f => st.sel.has(f.path)).length, cb = tr.querySelector('input');
      cb.checked = sv.length > 0 && n === sv.length; cb.indeterminate = n > 0 && n < sv.length; cb.disabled = !sv.length;
      tr.querySelector('.lib-s').textContent = n ? TX(n + ' ausgewählt', n + ' selected') : '';
      tr.classList.toggle('off', !sv.length);
    }
  }

  function renderLib() {
    $('libDir').textContent = st.dir || '–';
    $('libDir').title = st.dir;
    $('libQ').placeholder = TX('Filtern: Auto, Strecke, Dateiname …', 'Filter: car, track, file name …');

    const tracks = [...new Set(st.files.map(trackKey).filter(Boolean))].sort((a, b) => a.localeCompare(b, LOC()));
    if (st.track && !tracks.includes(st.track)) st.track = '';
    $('libTrack').innerHTML = `<option value="">${TX('Alle Strecken', 'All tracks')}</option>` +
      tracks.map(t => `<option${t === st.track ? ' selected' : ''}>${esc(t)}</option>`).join('');

    for (const p of [...st.sel]) { const f = byPath.get(p); if (!f || !selectable(f)) st.sel.delete(p); }

    const vis = visible();
    $('libBody').innerHTML =
      !st.listed ? emptyRow(TX('Lese Ordner …', 'Reading folder …'))
      : !st.exists ? emptyRow(TX('Ordner nicht gefunden. Wähle den iRacing-Telemetrie-Ordner (normalerweise Dokumente\\iRacing\\telemetry) oder lade eine Datei von woanders.',
        'Folder not found. Choose the iRacing telemetry folder (usually Documents\\iRacing\\telemetry) or add a file from elsewhere.'))
      : !st.files.length ? emptyRow(TX('Keine .ibt-Dateien in diesem Ordner. In iRacing startet und stoppt Alt+L die Telemetrie-Aufnahme.',
        'No .ibt files in this folder. In iRacing, Alt+L starts and stops telemetry recording.'))
      : !vis.length ? emptyRow(TX('Keine Datei passt zum Filter.', 'No file matches the filter.'))
      : groupedHTML(vis);
    $('libCount').textContent = (vis.length !== st.files.length ? vis.length + ' / ' : '') + st.files.length + TX(' Dateien', ' files');
    syncControls(vis);
  }

  // header checkbox, load button and hint
  function syncControls(vis = visible()) {
    const sv = vis.filter(selectable), n = sv.filter(f => st.sel.has(f.path)).length;
    const all = $('libAll');
    all.disabled = !sv.length;
    all.checked = sv.length > 0 && n === sv.length;
    all.indeterminate = n > 0 && n < sv.length;
    syncGroups(vis);

    // files read again take no new place
    const k = st.sel.size, free = SL.MAXF - SL.files.length, b = $('libLoad'), h = $('libHint');
    const kNew = st.files.filter(f => st.sel.has(f.path) && !isStale(f)).length;
    b.textContent = k ? TX(k === 1 ? '1 Datei laden' : k + ' Dateien laden', k === 1 ? 'Load 1 file' : 'Load ' + k + ' files') : TX('Auswahl laden', 'Load selection');
    b.disabled = !k || kNew > free || st.busy;
    h.className = 'lib-hint' + (kNew > free ? ' w' : '');
    h.textContent = kNew > free
      ? TX('Höchstens ' + Math.max(free, 0) + ' weitere – maximal ' + SL.MAXF + ' Dateien.', 'At most ' + Math.max(free, 0) + ' more – maximum ' + SL.MAXF + ' files.')
      : TX('Klick wählt aus · Umschalt+Klick wählt einen Bereich · Doppelklick lädt sofort', 'Click selects · Shift+click selects a range · double-click loads at once');
  }

  function setSel(path, on) {
    if (on) st.sel.add(path); else st.sel.delete(path);
    const tr = $('libBody').querySelector(`tr[data-p="${CSS.escape(path)}"]`);
    if (tr) { tr.classList.toggle('sel', on); tr.querySelector('input').checked = on; }
  }

  // ---------- data ----------
  let refreshing = null;
  function refresh() {
    return refreshing ||= (async () => {
      try {
        const r = await D.call('listFolder');
        st.dir = r.dir; st.exists = r.exists; st.files = r.files || [];
        byPath = new Map(st.files.map(f => [f.path, f]));
      } catch (e) { SL.msg(e.message); }
      finally { st.listed = true; refreshing = null; renderLib(); }
    })();
  }

  async function loadPaths(paths) {
    const items = paths.map(p => byPath.get(p)).filter(f => f && selectable(f));
    if (st.busy || !items.length) return;
    st.busy = true; syncControls();
    if (dlg.open) dlg.close();
    try { await SL.loadFiles(items.map(D.diskFile)); }
    finally { st.busy = false; for (const f of items) st.sel.delete(f.path); renderLib(); }
  }

  // ---------- library as dialog (once files are loaded) ----------
  function openLibrary() {
    if (!document.body.classList.contains('empty')) {
      dlg.append(lib);
      if (!dlg.open) dlg.showModal();
    }
    refresh();
    $('libQ').focus();
  }
  dlg.addEventListener('close', () => $('drop').before(lib));
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); }); // backdrop

  // ---------- events ----------
  $('libBody').addEventListener('click', e => {
    const grp = e.target.closest('tr.lib-grp');
    if (grp) {
      const car = grp.dataset.car;
      if (e.target.matches('input')) { // checkbox: select or clear all files of that car
        for (const f of visible().filter(f => carOf(f) === car && selectable(f))) setSel(f.path, e.target.checked);
        syncControls(); return;
      }
      if (st.q.trim()) return; // a text filter keeps every group open
      if (st.open.has(car)) st.open.delete(car); else st.open.add(car); // anywhere else: open or close the group
      renderLib(); $('libBody').querySelector(`tr.lib-grp[data-car="${CSS.escape(car)}"] .lib-tg`)?.focus();
      return;
    }
    const tr = e.target.closest('tr[data-p]'); if (!tr) return;
    const f = byPath.get(tr.dataset.p); if (!f || !selectable(f)) return;
    const on = e.target.matches('input') ? e.target.checked : !st.sel.has(f.path);
    // Shift+click: the range between the anchor and this file, as shown; an anchor in a group that is closed
    // now (or filtered out) gives no range, then only this file toggles
    const vis = e.shiftKey && st.anchor ? shown() : [], a = vis.findIndex(x => x.path === st.anchor), b = vis.findIndex(x => x.path === f.path);
    if (a >= 0 && b >= 0) { for (const x of vis.slice(Math.min(a, b), Math.max(a, b) + 1)) if (selectable(x)) setSel(x.path, on); }
    else setSel(f.path, on);
    st.anchor = f.path;
    syncControls();
  });
  $('libBody').addEventListener('dblclick', e => {
    const tr = e.target.closest('tr[data-p]'); if (!tr || e.target.matches('input')) return;
    loadPaths([tr.dataset.p]);
  });
  $('libAll').addEventListener('change', e => {
    for (const f of visible()) if (selectable(f)) setSel(f.path, e.target.checked);
    syncControls();
  });
  $('libList').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.target.matches('button') && st.sel.size && !$('libLoad').disabled) { e.preventDefault(); loadPaths([...st.sel]); }
  });
  $('libQ').addEventListener('input', e => { st.q = e.target.value; renderLib(); });
  $('libQ').addEventListener('keydown', e => {
    if (e.key === 'Enter' && st.sel.size && !$('libLoad').disabled) { e.preventDefault(); loadPaths([...st.sel]); }
  });
  $('libTrack').addEventListener('change', e => { st.track = e.target.value; renderLib(); });
  $('libLoad').addEventListener('click', () => loadPaths([...st.sel]));
  $('libRefresh').addEventListener('click', () => refresh());
  $('libOpen').addEventListener('click', () => D.call('openFolder').catch(e => SL.msg(e.message)));
  $('libClose').addEventListener('click', () => dlg.close());
  $('libChoose').addEventListener('click', async () => {
    try {
      const dir = await D.call('chooseFolder');
      if (!dir) return;
      st.dir = dir; st.listed = false; st.sel.clear(); st.track = ''; renderLib();
      await refresh();
      SL.msg(TX('Telemetrie-Ordner: ', 'Telemetry folder: ') + dir);
    } catch (e) { SL.msg(e.message); }
  });
  // any file from anywhere: the page's own file input (native Windows dialog, .ibt and .json)
  $('libOther').addEventListener('click', () => { if (dlg.open) dlg.close(); $('file').click(); });
  $('bLib').addEventListener('click', openLibrary);

  // drop files anywhere on the window (the drop zone handles its own drops)
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => {
    if (e.defaultPrevented) return;
    e.preventDefault();
    if (e.dataTransfer && e.dataTransfer.files.length) { if (dlg.open) dlg.close(); SL.loadFiles(e.dataTransfer.files); }
  });
  window.addEventListener('keydown', e => {
    if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'o') { e.preventDefault(); openLibrary(); }
  });

  // new / finished recordings in the telemetry folder
  D.on('folderChanged', () => { if (libVisible()) refresh(); else st.listed && (st.stale = true); });
  const obs = new MutationObserver(() => { if (st.stale && libVisible()) { st.stale = false; refresh(); } });
  obs.observe(document.body, { attributes: true, attributeFilter: ['class'] });

  SL.onRender = renderLib; // after every page render: loaded markers, file limit
  SL.openLibrary = openLibrary;
  SL.applyLang();
  renderLib();

  (async () => {
    try {
      const init = await D.call('init');
      st.dir = init.telemetryDir; renderLib();
      // files passed on the command line ("Open with" / file association), added after the stored session is back
      if (init.startup && init.startup.length) { await SL.ready; SL.loadFiles(init.startup.map(D.diskFile)); }
    } catch (e) { SL.msg(e.message); }
    refresh();
  })();
})();
