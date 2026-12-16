// Stintlab offline support for the web version (the desktop app does not register this worker).
// On the first visit it stores the page, the font, jsPDF and the icon, so Stintlab opens and
// works without internet afterwards, including the PDF report.
//  - the page: newest version when online, the stored copy when offline
//  - everything else: answered from the store at once and refreshed in the background
// Add new files the page needs to FILES. Changing CACHE is not needed for updates.
const CACHE = 'stintlab';
const FILES = [
  './',
  'manifest.webmanifest',
  'icon.png',
  'fonts/fonts.css',
  'fonts/schibsted-latin.woff2',
  'fonts/schibsted-latin-ext.woff2',
  'lib/jspdf.umd.min.js',
  'lib/jspdf.plugin.autotable.min.js'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

const store = (key, res) => {
  if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(key, copy)); }
  return res;
};

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;

  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(res => store('./', res)).catch(() => caches.match('./')));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => {
    const net = fetch(req).then(res => store(req, res));
    if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
    return net;
  }));
});
