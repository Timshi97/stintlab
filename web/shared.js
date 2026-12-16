// Stintlab – shared helpers.
// Code that more than one part of Stintlab needs lives here once, instead of being copied: the page
// (index.html: analysis core and UI) and the desktop extras (desktop/wwwroot/desktop.js) both use it.
// Loaded before every other script, in the browser and in the desktop app. Keep it free of page state:
// language, formatting and small utilities only. Exposed as window.SLShared (and module.exports in Node).
(() => {
  let lang = 'de';

  // version: the deploy and release workflows replace the placeholder (web: date + commit, desktop: tag)
  const V = '__STINTLAB_VERSION__', VERSION = V.startsWith('__') ? 'dev' : V;

  // language: TX(de, en) picks a text, TR([de, en]) picks from a pair, LOC() is the number/date locale
  const TX = (de, en) => lang === 'en' ? en : de;
  const TR = x => Array.isArray(x) ? x[lang === 'en' ? 1 : 0] : x;
  const LOC = () => lang === 'en' ? 'en-GB' : 'de-DE';

  // number with d decimals in the current language; '–' for missing values
  const nf = (x, d = 2) => Number.isFinite(x) ? x.toLocaleString(LOC(), { minimumFractionDigits: d, maximumFractionDigits: d }) : '–';
  // lap time m:ss.sss
  const lt = s => {
    if (!Number.isFinite(s)) return '–';
    const m = Math.floor(s / 60), r = s - m * 60;
    return m + ':' + (r < 10 ? '0' : '') + r.toLocaleString(LOC(), { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  };
  // fuel per lap: litres and, in brackets, the share of the full tank – "2,85 l (4,91 %)".
  // Use this wherever fuel per lap is shown.
  const fuelLap = (litres, tank) => !Number.isFinite(litres) ? '–'
    : nf(litres, 2) + ' l' + (tank > 0 ? ' (' + nf(litres / tank * 100, 2) + ' %)' : '');
  // file size in MB
  const mb = bytes => (bytes / 1048576).toLocaleString(LOC(), { maximumFractionDigits: bytes < 10485760 ? 1 : 0 }) + ' MB';
  // local date as YYYY-MM-DD, for file names
  const dateStamp = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

  // car class from the car name, for grouping lists: 0 GTP, 1 GT3, 2 GT4, 3 everything else.
  // GTP cars without "GTP" in the name are listed by model; a GT3 Cup car is not a GT3.
  const carClass = car => {
    const s = String(car || '');
    if (/\bGTP\b|\bLMH\b|\bLMDh\b|valkyrie|499p|m hybrid v8|arx-06|v-series\.r|\b963\b/i.test(s)) return 0;
    if (/GT3(?!\s*Cup)/i.test(s)) return 1;
    if (/GT4/i.test(s)) return 2;
    return 3;
  };
  const className = k => ['GTP', 'GT3', 'GT4'][k] || TX('Andere', 'Other');
  // compare two car names: class order (GTP, GT3, GT4, other), then name
  const carOrder = (a, b) => carClass(a) - carClass(b) || String(a || '').localeCompare(String(b || ''), LOC(), { sensitivity: 'base' });

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = id => document.getElementById(id);

  const SH = {
    get lang() { return lang; },
    setLang: l => { lang = l === 'en' ? 'en' : 'de'; },
    VERSION, TX, TR, LOC, nf, lt, fuelLap, mb, dateStamp, carClass, className, carOrder, esc, $
  };
  globalThis.SLShared = SH;
  if (typeof module !== 'undefined') module.exports = SH;
})();
