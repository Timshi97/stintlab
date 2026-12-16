// Stintlab Desktop – bridge between the page and the native host (WebView2).
// Loaded before the main script. In a plain browser (no chrome.webview) it does nothing,
// so index.html keeps working as the web version.
(() => {
  const wv = window.chrome && window.chrome.webview;
  if (!wv) return;

  let seq = 0;
  const pending = new Map(), listeners = {};
  wv.addEventListener('message', e => {
    const m = e.data;
    if (!m || typeof m !== 'object') return;
    if (m.id != null && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      if (m.ok) p.res(m.result); else p.rej(new Error(m.error || 'Fehler / error'));
      return;
    }
    if (m.event) for (const f of listeners[m.event] || []) { try { f(m.data); } catch (err) { console.error(err); } }
  });

  // call('cmd', {args}) → Promise with the host's result
  const call = (cmd, args = {}) => new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, { res, rej });
    wv.postMessage({ ...args, id, cmd });
  });

  // File-like object for a file on disk. loadFiles() only needs name, size, arrayBuffer() and text().
  // The bytes are streamed by the host from https://app.stintlab/__file (no base64 round trip).
  const diskFile = info => {
    const get = async () => {
      const r = await fetch('/__file?p=' + encodeURIComponent(info.path), { cache: 'no-store' });
      if (!r.ok) throw new Error((r.status === 404 ? 'Datei nicht gefunden / file not found' : r.status === 409 ? 'Datei ist gesperrt / file is locked' : 'Datei nicht lesbar / cannot read file') + ' (' + r.status + ')');
      return r;
    };
    return {
      name: info.name, size: info.size, path: info.path,
      arrayBuffer: async () => (await get()).arrayBuffer(),
      text: async () => (await get()).text()
    };
  };

  const toBase64 = blob => new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).slice(String(fr.result).indexOf(',') + 1));
    fr.onerror = () => rej(fr.error);
    fr.readAsDataURL(blob);
  });

  window.desktop = {
    call, diskFile,
    on: (ev, f) => { (listeners[ev] = listeners[ev] || []).push(f); },
    // Same shape the web version uses for downloads: save({ filename, data }) with a string or Blob.
    // Throws { code: 'declined' } when the user cancels the save dialog.
    downloads: {
      async save({ filename, data }) {
        const payload = data instanceof Blob ? { base64: await toBase64(data) } : { text: String(data) };
        const path = await call('saveFile', { filename, ...payload });
        if (!path) throw Object.assign(new Error('declined'), { code: 'declined' });
        return path;
      }
    }
  };
})();
