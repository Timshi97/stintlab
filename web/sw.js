// Stintlab offline support for the web version (the desktop app does not register this worker).
// On the first visit it stores the page, the font, jsPDF and the icon, so Stintlab opens and
// works without internet afterwards, including the PDF report.
//  - the page and its scripts (CODE): newest version when online, the stored copy when offline
//  - everything else: answered from the store at once and refreshed in the background
// Add new files the page needs to FILES. Changing CACHE is not needed for updates.
const CACHE = 'stintlab';
// the page's own scripts: always from the same version as the page (network first)
const CODE = ['shared.js', 'core.js'];
const FILES = [
  './',
  'shared.js',
  'core.js',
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

  // the page and its scripts (CODE) must always match: newest when online, stored copy when offline
  const code = CODE.find(f => new URL(req.url).pathname.endsWith('/' + f));
  if (req.mode === 'navigate' || code) {
    const key = req.mode === 'navigate' ? './' : code;
    e.respondWith(fetch(req).then(res => store(key, res)).catch(() => caches.match(key)));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => {
    const net = fetch(req).then(res => store(req, res));
    if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
    return net;
  }));
});
