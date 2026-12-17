// Stintlab – analysis core: IBT parsing, lap building, analysis, race model. No DOM.
// Used by the page (index.html), by the parsing worker (built in index.html from shared.js + this file)
// and by the tests (tests/, in Node). Exposed as window.SLCore (module.exports in Node).
(() => {
const SH = typeof module !== 'undefined' ? require('./shared.js') : globalThis.SLShared;
const { TX, TR, nf } = SH;
const NSEG = 20, NB = 250;
// Version of what extractFile returns. Raise it when a file gains data that older stored sessions lack
// (2: tread left per zone, wear.remainZ; 3: setup name, setup/setupMod); the page then reads such a file
// again when it is loaded again.
const FORMAT = 3;
const CORNERS = ['LF', 'RF', 'LR', 'RR'];

// Conditions from the session string (what was set in iRacing)
const COND_Y = [
  { k: 'trackT', label: ['Streckentemperatur (Vorgabe)', 'Track temperature (set)'], y: 'TrackSurfaceTemp', num: true, unit: '°C', tol: 0 },
  { k: 'airT', label: ['Lufttemperatur (Vorgabe)', 'Air temperature (set)'], y: 'TrackAirTemp', num: true, unit: '°C', tol: 0 },
  { k: 'wType', label: ['Wettermodus', 'Weather mode'], y: 'TrackWeatherType' },
  { k: 'skies', label: ['Bewölkung (Vorgabe)', 'Skies (set)'], y: 'TrackSkies' },
  { k: 'precip', label: ['Niederschlag (Vorgabe)', 'Precipitation (set)'], y: 'TrackPrecipitation', num: true, unit: '%', tol: 0.5 },
  { k: 'fog', label: ['Nebel (Vorgabe)', 'Fog (set)'], y: 'TrackFogLevel', num: true, unit: '%', tol: 0.5 },
  { k: 'hum', label: ['Luftfeuchtigkeit (Vorgabe)', 'Humidity (set)'], y: 'TrackRelativeHumidity', num: true, unit: '%', tol: 5 },
  { k: 'wind', label: ['Wind (Vorgabe)', 'Wind (set)'], y: 'TrackWindVel', num: true, unit: 'm/s', tol: 1 },
  { k: 'windDir', label: ['Windrichtung (Vorgabe)', 'Wind direction (set)'], y: 'TrackWindDir', num: true, unit: 'rad', tol: 0.35 },
  { k: 'press', label: ['Luftdruck (Vorgabe)', 'Air pressure (set)'], y: 'TrackAirPressure', num: true, unit: '', tol: 0.1 },
  { k: 'date', label: ['Datum in der Sim', 'Date in sim'], y: 'Date' },
  { k: 'tod', label: ['Uhrzeit in der Sim', 'Time of day in sim'], y: 'TimeOfDay' },
  { k: 'rubber', label: ['Gummi auf der Strecke', 'Track rubber'], y: 'SessionTrackRubberState' },
  { k: 'dyn', label: ['Dynamische Strecke', 'Dynamic track'], y: 'TrackDynamicTrack' },
  { k: 'build', label: ['iRacing-Version (Build)', 'iRacing build'], y: 'BuildVersion' }
];
// Conditions measured in telemetry (averaged over counted laps)
const WET = [['unbekannt', 'unknown'], ['trocken', 'dry'], ['überwiegend trocken', 'mostly dry'], ['sehr leicht nass', 'very lightly wet'], ['leicht nass', 'lightly wet'], ['mäßig nass', 'moderately wet'], ['sehr nass', 'very wet'], ['extrem nass', 'extremely wet']];
const SKY = [['klar', 'clear'], ['teils bewölkt', 'partly cloudy'], ['überwiegend bewölkt', 'mostly cloudy'], ['bedeckt', 'overcast']];
const COND_T = [
  { k: 'tt', label: ['Streckentemperatur gemessen Ø', 'Track temperature measured Ø'], unit: '°C', tol: 1, d: 1 },
  { k: 'at', label: ['Lufttemperatur gemessen Ø', 'Air temperature measured Ø'], unit: '°C', tol: 1, d: 1 },
  { k: 'wet', label: ['Streckennässe gemessen (max.)', 'Track wetness measured (max)'], en: WET },
  { k: 'pr', label: ['Niederschlag gemessen Ø', 'Precipitation measured Ø'], unit: '%', tol: 1, d: 0 },
  { k: 'fog', label: ['Nebel gemessen Ø', 'Fog measured Ø'], unit: '%', tol: 1, d: 0 },
  { k: 'hum', label: ['Luftfeuchtigkeit gemessen Ø', 'Humidity measured Ø'], unit: '%', tol: 5, d: 0 },
  { k: 'wind', label: ['Wind gemessen Ø', 'Wind measured Ø'], unit: 'm/s', tol: 1, d: 1 },
  { k: 'sky', label: ['Bewölkung gemessen', 'Skies measured'], en: SKY },
  { k: 'sun', label: ['Sonnenstand Ø', 'Sun elevation Ø'], unit: '°', tol: 8, d: 0 }
];

function cstr(u8, off, len) {
  let s = '';
  for (let i = 0; i < len; i++) { const c = u8[off + i]; if (!c) break; s += String.fromCharCode(c); }
  return s;
}

function parseIbt(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  if (buf.byteLength < 144) throw new Error(TX('Datei zu klein – keine .ibt-Telemetrie', 'File too small – not .ibt telemetry'));
  const h = {
    ver: dv.getInt32(0, true), tickRate: dv.getInt32(8, true),
    infoLen: dv.getInt32(16, true), infoOff: dv.getInt32(20, true),
    numVars: dv.getInt32(24, true), varOff: dv.getInt32(28, true),
    bufLen: dv.getInt32(36, true), bufOff: dv.getInt32(52, true),
    startDate: Number(dv.getBigInt64(112, true)), recCount: dv.getInt32(140, true)
  };
  if (h.ver < 1 || h.ver > 9 || h.numVars <= 0 || h.numVars > 5000 || h.bufLen <= 0 || h.varOff + h.numVars * 144 > buf.byteLength)
    throw new Error(TX('Unbekanntes Dateiformat – ist das eine iRacing-.ibt-Datei?', 'Unknown file format – is this an iRacing .ibt file?'));
  const vars = {};
  for (let i = 0; i < h.numVars; i++) {
    const o = h.varOff + i * 144;
    const name = cstr(u8, o + 16, 32);
    vars[name] = { type: dv.getInt32(o, true), off: dv.getInt32(o + 4, true), count: dv.getInt32(o + 8, true), unit: cstr(u8, o + 112, 32) };
  }
  const maxRec = Math.floor((buf.byteLength - h.bufOff) / h.bufLen);
  h.n = h.recCount > 0 ? Math.min(h.recCount, maxRec) : maxRec;
  let yaml = '';
  if (h.infoLen > 0 && h.infoOff + h.infoLen <= buf.byteLength) {
    yaml = new TextDecoder('windows-1252').decode(u8.subarray(h.infoOff, h.infoOff + h.infoLen));
  }
  const reader = (...names) => {
    for (const nm of names) {
      const v = vars[nm]; if (!v) continue;
      const off = v.off;
      switch (v.type) {
        case 0: case 1: return b => u8[b + off];
        case 2: case 3: return b => dv.getInt32(b + off, true);
        case 4: return b => dv.getFloat32(b + off, true);
        case 5: return b => dv.getFloat64(b + off, true);
      }
    }
    return null;
  };
  return { h, vars, yaml, reader };
}

// --- minimal YAML lookups (iRacing session string) ---
function yGet(y, key, from = 0) {
  const re = new RegExp('^\\s*' + key + ':\\s*(.*)$', 'm');
  const m = re.exec(y.slice(from));
  return m ? m[1].trim().replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1').trim() : null;
}
function yNum(s) { if (s == null) return null; const m = /-?[\d.]+/.exec(s); return m ? parseFloat(m[0]) : null; }

function parseYaml(y) {
  const out = {};
  out.track = yGet(y, 'TrackDisplayName') || yGet(y, 'TrackName') || 'Unbekannte Strecke';
  out.trackCfg = yGet(y, 'TrackConfigName') || '';
  out.trackId = yGet(y, 'TrackID') || out.track;
  out.trackLenKm = yNum(yGet(y, 'TrackLength'));
  out.sessionType = yGet(y, 'SessionType') || '';
  out.tankL = yNum(yGet(y, 'DriverCarFuelMaxLtr'));
  const pct = yNum(yGet(y, 'DriverCarMaxFuelPct'));
  if (out.tankL && pct && pct > 0 && pct <= 1) out.tankL = out.tankL * pct;
  const idx = yGet(y, 'DriverCarIdx');
  out.car = 'Unbekanntes Auto';
  // look for the driver list inside DriverInfo: a bare 'Drivers:' first matches 'MinDrivers:'
  // in WeekendInfo, and session results also contain '- CarIdx:' entries (without CarScreenName)
  const dInfo = y.indexOf('DriverInfo:'), di = y.indexOf('Drivers:', Math.max(dInfo, 0));
  if (di >= 0 && idx != null) {
    const parts = y.slice(di).split(/\n\s*- CarIdx:\s*/);
    for (const p of parts.slice(1)) {
      if (parseInt(p) === parseInt(idx)) { const nm = yGet(p, 'CarScreenName') || yGet(p, 'CarPath'); if (nm) { out.car = nm; break; } }
    }
  }
  // setup loaded in the garage: the .sto file name without folder and extension; modified = changed after loading
  const sn = yGet(y, 'DriverSetupName');
  out.setup = sn ? sn.split(/[\\/]/).pop().replace(/\.sto$/i, '').trim() : '';
  out.setupMod = yGet(y, 'DriverSetupIsModified') === '1';
  // session conditions as set in the sim
  out.cond = {};
  for (const c of COND_Y) { const v = yGet(y, c.y); if (v != null && v !== '') out.cond[c.k] = v; }
  // Tread remaining from the setup section (iRacing writes the last measured value there).
  // Section names differ per car (LeftFront, LeftFrontTire, LF …), so walk the indented tree.
  const ci = y.indexOf('CarSetup:');
  if (ci >= 0) {
    const tread = {}, stack = [];
    const CR = { LF: /(left.?front|front.?left|^lf|lf$)/, RF: /(right.?front|front.?right|^rf|rf$)/, LR: /(left.?rear|rear.?left|^lr|lr$)/, RR: /(right.?rear|rear.?right|^rr|rr$)/ };
    for (const ln of y.slice(ci).split('\n').slice(1)) {
      const m = /^(\s*)([^:#]+):\s*(.*)$/.exec(ln);
      if (!m) continue;
      const ind = m[1].length; if (ind === 0) break;
      while (stack.length && stack.at(-1).ind >= ind) stack.pop();
      const key = m[2].trim();
      if (m[3] === '') { stack.push({ ind, name: key.toLowerCase().replace(/[\s_]/g, '') }); continue; }
      if (!/^treadremaining$/i.test(key)) continue;
      const nums = (m[3].match(/[\d.]+/g) || []).map(Number);
      if (!nums.length) continue;
      for (const [cn, re] of Object.entries(CR)) if (stack.some(s => re.test(s.name)) && tread[cn] == null) { tread[cn] = nums.reduce((p, q) => p + q, 0) / nums.length; break; }
    }
    if (Object.keys(tread).length === 4) out.tread = tread;
  }
  return out;
}

// --- build laps from samples ---
function extractFile(buf, fileName) {
  const { h, vars, yaml, reader } = parseIbt(buf);
  const meta = parseYaml(yaml);
  const rT = reader('SessionTime'), rP = reader('LapDistPct');
  if (!rT || !rP) throw new Error(TX('Datei enthält keine Rundendaten (SessionTime/LapDistPct fehlen)', 'File contains no lap data (SessionTime/LapDistPct missing)'));
  const rS = reader('Speed'), rF = reader('FuelLevel'), rPit = reader('OnPitRoad');
  const rSurf = reader('PlayerTrackSurface'), rOn = reader('IsOnTrack', 'IsOnTrackCar');
  const rInc = reader('PlayerCarMyIncidentCount', 'PlayerCarDriverIncidentCount');
  const rTT = reader('TrackTempCrew', 'TrackTemp'), rAT = reader('AirTemp'), rW = reader('TrackWetness');
  const wearR = [];
  for (const c of CORNERS) for (const s of ['L', 'M', 'R']) wearR.push(reader(c + 'wear' + s));
  const hasWear = wearR.every(Boolean);
  const envR = { pr: reader('Precipitation'), fog: reader('FogLevel'), hum: reader('RelativeHumidity'), wind: reader('WindVel'), sky: reader('Skies'), sun: reader('SolarAltitude') };
  const envK = Object.keys(envR).filter(k => envR[k]);
  // tyres, live in .ibt files: carcass temperature across the tread (L, M, R) and hot pressure, per corner
  const tyT = CORNERS.flatMap(c => ['L', 'M', 'R'].map(s => reader(c + 'tempC' + s))), tyP = CORNERS.map(c => reader(c + 'pressure'));
  const hasTT = tyT.every(Boolean), hasTP = tyP.every(Boolean);
  const pU = hasTP ? (vars.LFpressure.unit || '').toLowerCase() : '';
  const pk = /psi/.test(pU) ? 6.894757 : /bar/.test(pU) ? 100 : pU === 'pa' ? 0.001 : 1; // → kPa

  const laps = [], wearSnaps = [];
  let cur = null, pT = null, pP = null, pF = null, lastWear = null, resetFlag = true;
  const newLap = (t, f, inc) => ({
    start: t, fuelStart: f, incStart: inc, pit: false, off: 0, ttSum: 0, atSum: 0, nT: 0, wet: 0, vmax: 0,
    bt: [t], nextSeg: 1, env: Object.fromEntries(envK.map(k => [k, 0])), spd: new Array(NB).fill(null), tim: new Array(NB).fill(null), afterReset: resetFlag,
    tyT: hasTT ? new Array(12).fill(0) : null, tyP: hasTP ? new Array(4).fill(0) : null, nTy: 0
  });
  for (let i = 0; i < h.n; i++) {
    const b = h.bufOff + i * h.bufLen;
    const t = rT(b);
    let p = rP(b);
    if (p < 0 && p > -0.01) p = 0; // iRacing reports tiny negatives right at the line; -1 means not in world
    const on = rOn ? rOn(b) : 1;
    const f = rF ? rF(b) : 0;
    if (hasWear) {
      const w = wearR.map(r => r(b));
      if (!lastWear || w.some((v, k) => Math.abs(v - lastWear[k]) > 1e-5)) { wearSnaps.push({ t, w }); lastWear = w; }
    }
    if (!on || p < 0 || !(t >= 0)) { cur = null; pP = null; resetFlag = true; continue; }
    if (pP != null) {
      if (pP > 0.85 && p < 0.15) {
        const fr = (1 - pP) / ((1 - pP) + p);
        const tc = pT + fr * (t - pT), fc = pF + fr * (f - pF);
        const inc = rInc ? rInc(b) : 0;
        if (cur && cur.bt.length === NSEG) { cur.bt.push(tc); cur.end = tc; cur.fuelEnd = fc; cur.inc = inc - cur.incStart; laps.push(cur); }
        cur = newLap(tc, fc, inc); resetFlag = false;
      } else if (p < pP - 0.02 || p - pP > 0.1) {
        cur = null; resetFlag = true; // teleport / tow / reset
      } else if (cur) {
        while (cur.nextSeg < NSEG && p >= cur.nextSeg / NSEG && pP < cur.nextSeg / NSEG) {
          const bd = cur.nextSeg / NSEG;
          cur.bt.push(pT + (bd - pP) / (p - pP) * (t - pT)); cur.nextSeg++;
        }
        if (cur.nextSeg < NSEG && p >= cur.nextSeg / NSEG) cur.nextSeg = 99; // skipped boundary → invalid seg data
      }
    }
    if (cur) {
      if (rPit && rPit(b)) cur.pit = true;
      if (rSurf) { const s = rSurf(b); if (s === 0) cur.off++; if (s === 1 || s === 2) cur.pit = true; }
      if (rTT) { cur.ttSum += rTT(b); cur.atSum += rAT ? rAT(b) : 0; }
      cur.nT++;
      for (const k of envK) cur.env[k] += envR[k](b);
      if (hasTT || hasTP) { if (hasTT) tyT.forEach((r, k) => cur.tyT[k] += r(b)); if (hasTP) tyP.forEach((r, k) => cur.tyP[k] += r(b) * pk); cur.nTy++; }
      if (rW) cur.wet = Math.max(cur.wet, rW(b));
      const v = rS ? rS(b) : 0; if (v > cur.vmax) cur.vmax = v;
      const bin = Math.min(NB - 1, Math.floor(p * NB));
      if (cur.spd[bin] == null) { cur.spd[bin] = v * 3.6; cur.tim[bin] = t - cur.start; }
    }
    pT = t; pP = p; pF = f;
  }
  // finalize lap objects; % values may come as 0–1 fractions
  const frac = {};
  for (const k of ['pr', 'fog', 'hum']) if (envK.includes(k)) frac[k] = laps.every(l => !l.nT || l.env[k] / l.nT <= 1.0001);
  const envOf = l => {
    if (!l.nT || !envK.length) return null;
    const e = {};
    for (const k of envK) {
      let v = l.env[k] / l.nT;
      if (frac[k]) v *= 100;
      if (k === 'sun') v = v * 180 / Math.PI;
      e[k] = +v.toFixed(2);
    }
    return e;
  };
  const out = laps.map((l, i) => {
    const seg = []; for (let k = 0; k < NSEG; k++) seg.push(+(l.bt[k + 1] - l.bt[k]).toFixed(4));
    fillGaps(l.spd); fillGaps(l.tim);
    return {
      n: i + 1, start: +l.start.toFixed(3), time: +(l.end - l.start).toFixed(4),
      fuelStart: +l.fuelStart.toFixed(3), fuel: +(l.fuelStart - l.fuelEnd).toFixed(4),
      pit: l.pit, off: l.off, inc: l.inc, vmax: Math.round(l.vmax * 3.6),
      tt: l.nT && rTT ? +(l.ttSum / l.nT).toFixed(1) : null, at: l.nT && rAT ? +(l.atSum / l.nT).toFixed(1) : null, wet: rW ? l.wet : null, env: envOf(l),
      seg, spd: l.spd.map(v => v == null ? null : +v.toFixed(1)), tim: l.tim.map(v => v == null ? null : +v.toFixed(3)),
      reset: l.afterReset,
      tyre: l.nTy ? { t: l.tyT ? l.tyT.map(v => +(v / l.nTy).toFixed(1)) : null, p: l.tyP ? l.tyP.map(v => +(v / l.nTy).toFixed(1)) : null } : null
    };
  });
  assignStints(out);
  dropStaticTyres(out);
  const stints = stintWear(out, wearSnaps);
  return {
    fmt: FORMAT, fileName, car: meta.car, setup: meta.setup, setupMod: meta.setupMod, track: meta.track, trackCfg: meta.trackCfg, trackId: meta.trackId, trackLenKm: meta.trackLenKm,
    sessionType: meta.sessionType, tankL: meta.tankL, tread: meta.tread || null, cond: meta.cond,
    date: h.startDate > 0 ? h.startDate * 1000 : null, laps: out, stints, hasWear
  };
}

// A tyre channel that does not change from lap to lap within a stint is not live: some cars or builds fill it
// only in the pits, so it jumps at a stop and stays put on track. Drop it unless it changes within some stint.
function dropStaticTyres(laps) {
  for (const k of ['t', 'p']) {
    const st = new Map();
    for (const l of laps) if (l.stint > 0 && l.tyre && l.tyre[k]) { if (!st.has(l.stint)) st.set(l.stint, []); st.get(l.stint).push(String(l.tyre[k])); }
    const multi = [...st.values()].filter(v => v.length > 1);
    if (multi.length && !multi.some(v => v.some(x => x !== v[0]))) for (const l of laps) if (l.tyre) l.tyre[k] = null;
  }
  for (const l of laps) if (l.tyre && !l.tyre.t && !l.tyre.p) l.tyre = null;
}

function fillGaps(a) {
  let last = -1;
  for (let i = 0; i < a.length; i++) {
    if (a[i] == null) continue;
    if (last >= 0 && i - last > 1) for (let j = last + 1; j < i; j++) a[j] = a[last] + (a[i] - a[last]) * (j - last) / (i - last);
    if (last < 0) for (let j = 0; j < i; j++) a[j] = a[i];
    last = i;
  }
  if (last >= 0) for (let j = last + 1; j < a.length; j++) a[j] = a[last];
}

function assignStints(laps) {
  let stint = 0, age = 0, prevPit = true;
  for (const l of laps) {
    if (l.reset) prevPit = true;
    if (l.pit) { l.stint = 0; l.age = 0; prevPit = true; continue; }
    if (prevPit) { stint++; age = 0; }
    age++; l.stint = stint; l.age = age; prevPit = false;
  }
}

function stintWear(laps, snaps) {
  const ids = [...new Set(laps.filter(l => l.stint > 0).map(l => l.stint))];
  return ids.map(s => {
    const ls = laps.filter(l => l.stint === s);
    const tS = ls[0].start, last = ls[ls.length - 1], tE = last.start + last.time;
    const next = laps.find(l => l.stint > s);
    const tN = next ? next.start : Infinity;
    const res = { id: s, laps: ls.length, wear: null };
    if (snaps.length) {
      let st = snaps[0].w; for (const sn of snaps) { if (sn.t <= tS) st = sn.w; else break; }
      const after = snaps.filter(sn => sn.t > tE && sn.t < tN);
      if (after.length) {
        const en = st.map((_, k) => Math.min(...after.map(a => a.w[k])));
        const used = CORNERS.map((c, ci) => {
          let a = 0; for (let j = 0; j < 3; j++) a += st[ci * 3 + j] - en[ci * 3 + j];
          return a / 3 * 100;
        });
        const remain = CORNERS.map((c, ci) => (en[ci * 3] + en[ci * 3 + 1] + en[ci * 3 + 2]) / 3 * 100);
        // tread left per zone after the stint, % (LF L, LF M, LF R, RF L …; L/R as seen in the direction of travel)
        const remainZ = en.map(v => v * 100);
        if (used.some(u => u > 0.01)) res.wear = { used, remain, remainZ, perLap: used.map(u => u / (ls.length + 1)) };
      }
    }
    return res;
  });
}

// --- statistics ---
const median = a => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const sd = a => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
function linreg(xs, ys) {
  const n = xs.length, mx = mean(xs), my = mean(ys);
  let sxy = 0, sxx = 0; for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
  const b = sxx ? sxy / sxx : 0; return { a: my - b * mx, b };
}

// status codes → label
const STATUS = {
  ok: ['gewertet', 'counted'], pit: ['In-/Outlap', 'In/out lap'], warm: ['Aufwärmrunde', 'Warm-up lap'], off: ['Offtrack', 'Off track'], inc: ['Incident', 'Incident'],
  slow: ['Ausreißer (langsam)', 'Outlier (slow)'], fast: ['Ausreißer (schnell)', 'Outlier (fast)'], man: ['Manuell aus', 'Manually off'], stint: ['Anderer Stint', 'Other stint'], win: ['Außerhalb Vergleichsfenster', 'Outside comparison window']
};

// The stint a session counts by default: the one with the most laps (the first of equal ones). 0 = no stint.
function mainStint(f) {
  return f.stints.reduce((a, s) => !a || s.laps > a.laps ? s : a, null)?.id || 0;
}

function analyze(files, S, raw) {
  raw = raw || files;
  // pass 1: per-file classification without window. A session counts exactly one stint – the chosen one
  // (stintSel), else the longest – so a car never has two laps at the same stint lap. Laps of the other
  // stints can't be switched on by hand; within the stint, a lap switched on or off by hand wins over the filters.
  const per = files.map(f => {
    const stintSel = f.stints.some(s => s.id === f.stintSel) ? f.stintSel : mainStint(f);
    const man = f.manual || {};
    const st = f.laps.map(l => {
      if (l.pit) return 'pit';
      if (stintSel && l.stint !== stintSel) return 'stint';
      const mv = man[l.key || l.n];
      if (mv === 'out') return 'man';
      if (mv === 'in') return 'ok';
      if (S.dropWarm && l.age === 1) return 'warm';
      if (S.dropOff && l.off > 3) return 'off';
      if (S.dropInc && l.inc > 0) return 'inc';
      return 'cand';
    });
    const cand = f.laps.filter((l, i) => st[i] === 'cand').map(l => l.time);
    const med = median(cand);
    f.laps.forEach((l, i) => {
      if (st[i] !== 'cand') return;
      if (l.time > med + S.thr) st[i] = 'slow';
      else if (S.dropFast && l.time < med - S.thr) st[i] = 'fast';
      else st[i] = 'ok';
    });
    return { f, st, stintSel, medAll: med };
  });
  // comparison window by tyre age (stint lap)
  let wMin = 1, wMax = Infinity;
  if (S.window === 'common' && per.length > 1) {
    for (const p of per) {
      const ages = p.f.laps.filter((l, i) => p.st[i] === 'ok').map(l => l.age);
      if (!ages.length) continue;
      wMin = Math.max(wMin, Math.min(...ages)); wMax = Math.min(wMax, Math.max(...ages));
    }
  } else if (S.window === 'fixed') { wMin = 1; wMax = S.winN; }
  let winFallback = false;
  if (wMax < wMin) { winFallback = true; wMin = 1; wMax = Infinity; }
  for (const p of per) {
    p.okBeforeWin = p.st.filter(s => s === 'ok').length;
    p.f.laps.forEach((l, i) => { if (p.st[i] === 'ok' && (l.age < wMin || l.age > wMax)) p.st[i] = 'win'; });
  }
  // metrics
  const cars = per.map(p => metrics(p, S));
  const ch = checks(cars, S, wMin, wMax, winFallback, raw);
  return { cars, wMin, wMax: wMax === Infinity ? null : wMax, checks: ch.list, issues: ch.issues, condRows: ch.rows, corners: cars.length ? cornerAnalysis(cars) : null };
}

function metrics(p, S) {
  const { f, st } = p;
  const valid = f.laps.filter((l, i) => st[i] === 'ok');
  const times = valid.map(l => l.time);
  const m = {
    id: f.id, f, st, n: valid.length, okBeforeWin: p.okBeforeWin, stintSel: p.stintSel,
    best: times.length ? Math.min(...times) : NaN, med: median(times), sd: sd(times)
  };
  // theoretical best from mini sectors
  if (valid.length) { let s = 0; for (let k2 = 0; k2 < NSEG; k2++) s += Math.min(...valid.map(l => l.seg[k2])); m.theo = s; } else m.theo = NaN;
  const fu = valid.map(l => l.fuel).filter(x => x > 0.05);
  m.fpl = fu.length ? median(fu) : NaN;
  // pace model over the stint: lap time = a + b × stint lap, fitted on the counted laps. It holds fuel
  // burn-off and tyre wear together, as driven in the test stint; the race model reuses it per stint.
  const ages = valid.map(l => l.age);
  const span = ages.length ? Math.max(...ages) - Math.min(...ages) : 0;
  if (valid.length >= 4 && span >= 3) { const r = linreg(ages, times); m.a = r.a; m.b = r.b; }
  else { m.a = times.length ? median(times) : NaN; m.b = 0; }
  m.ageMin = ages.length ? Math.min(...ages) : 0;
  m.maxAge = ages.length ? Math.max(...ages) : 0;
  const base = valid.length ? valid : f.laps.filter(l => !l.pit);
  const avg = arr => arr.length ? mean(arr) : null;
  const pick = g => base.map(g).filter(v => v != null && isFinite(v));
  m.envm = { tt: avg(pick(l => l.tt)), at: avg(pick(l => l.at)) };
  const w = pick(l => l.wet); m.envm.wet = w.length ? Math.max(...w) : null;
  for (const k of ['pr', 'fog', 'hum', 'wind', 'sky', 'sun']) m.envm[k] = avg(pick(l => l.env ? l.env[k] : null));
  if (m.envm.sky != null) m.envm.sky = Math.round(m.envm.sky);
  m.tt = m.envm.tt; m.at = m.envm.at; m.wet = m.envm.wet;
  m.fuelStart0 = valid.length ? valid[0].fuelStart : null;
  m.offs = f.laps.filter(l => !l.pit && l.off > 3).length;
  m.incs = f.laps.reduce((s, l) => s + (l.inc || 0), 0);
  // tyre wear
  const wS = p.stintSel ? f.stints.filter(s => s.id === p.stintSel && s.wear) : f.stints.filter(s => s.wear);
  const wUse = wS.length ? wS : f.stints.filter(s => s.wear).slice(0, 1);
  // remainZ: tread left per zone (12 values), missing in sessions saved before it was kept.
  // stint: where the tread left was measured; other: not in the counted stint (it had no measurement)
  if (wUse.length) m.wear = { perLap: CORNERS.map((_, i) => mean(wUse.map(s => s.wear.perLap[i]))), remain: wUse.at(-1).wear.remain, remainZ: wUse.at(-1).wear.remainZ || null, laps: Math.max(...wUse.map(s => s.laps)),
    stint: wUse.at(-1).id, other: !!p.stintSel && !wS.length };
  else if (f.tread && CORNERS.some(cn => f.tread[cn] < 99.5)) {
    const last = f.stints.at(-1);
    const L = last ? last.laps + 1 : 0;
    if (L) m.wear = { perLap: CORNERS.map(c => (100 - f.tread[c]) / L), remain: CORNERS.map(c => f.tread[c]), remainZ: null, laps: L - 1 };
  }
  if (m.wear) { m.wear.worst = Math.max(...m.wear.perLap); m.wear.worstC = CORNERS[m.wear.perLap.indexOf(m.wear.worst)]; }
  m.tyre = tyreStats(valid);
  // best lap ref for traces
  m.bestLap = valid.length ? valid.reduce((a, b) => (b.time < a.time ? b : a)) : null;
  return m;
}

// Tyres over the counted laps: carcass temperature per corner and tread zone (temp: LF L, LF M, LF R, RF L …),
// hot pressure per corner in kPa, and per stint lap the mean temperature and pressure of each corner.
// null when the file has no tyre channels (or the session was saved before they were read).
function tyreStats(laps) {
  const L = laps.filter(l => l.tyre), T = L.filter(l => l.tyre.t), P = L.filter(l => l.tyre.p);
  if (!T.length && !P.length) return null;
  const avg = (ls, g, n) => Array.from({ length: n }, (_, k) => mean(ls.map(l => g(l)[k])));
  const cornerT = l => CORNERS.map((_, c) => (l.tyre.t[c * 3] + l.tyre.t[c * 3 + 1] + l.tyre.t[c * 3 + 2]) / 3);
  const byAge = new Map();
  for (const l of L) { if (!byAge.has(l.age)) byAge.set(l.age, []); byAge.get(l.age).push(l); }
  const ages = [...byAge.keys()].sort((a, b) => a - b).map(age => {
    const ls = byAge.get(age), lt = ls.filter(l => l.tyre.t), lp = ls.filter(l => l.tyre.p);
    return { age, n: ls.length, temp: lt.length ? avg(lt, cornerT, 4) : null, press: lp.length ? avg(lp, l => l.tyre.p, 4) : null };
  });
  return { temp: T.length ? avg(T, l => l.tyre.t, 12) : null, press: P.length ? avg(P, l => l.tyre.p, 4) : null, n: L.length, ages };
}

function fileCond(f) {
  const o = {};
  for (const d of COND_Y) if (f.cond && f.cond[d.k] != null) o['y_' + d.k] = f.cond[d.k];
  const L = f.laps.filter(l => !l.pit);
  const av = g => { const v = L.map(g).filter(x => x != null && isFinite(x)); return v.length ? mean(v) : null; };
  o.t_tt = av(l => l.tt); o.t_at = av(l => l.at);
  const w = L.map(l => l.wet).filter(x => x != null); o.t_wet = w.length ? Math.max(...w) : null;
  for (const k of ['pr', 'fog', 'hum', 'wind', 'sky', 'sun']) o['t_' + k] = av(l => l.env ? l.env[k] : null);
  if (o.t_sky != null) o.t_sky = Math.round(o.t_sky);
  return o;
}

function shortList(a, n = 3) { return a.length <= n ? a.join(', ') : a.slice(0, n).join(', ') + ' +' + (a.length - n); }

// compares every loaded file (session), shows one value per car group
function conditionRows(cars, S, raw) {
  const rows = [], tolOf = t => t;
  const fc = raw.map(f => ({ f, c: fileCond(f) }));
  const defs = COND_Y.map(d => ({ ...d, key: 'y_' + d.k, yaml: true })).concat(COND_T.map(d => ({ ...d, key: 't_' + d.k, num: !d.en })));
  for (const d of defs) {
    const items = fc.map(x => ({ f: x.f, v: x.c[d.key] })).filter(x => x.v != null);
    if (!items.length) continue;
    const show = v => {
      if (v == null) return TX('nicht erfasst', 'not recorded');
      if (d.en) return TR(d.en[Math.round(v)]) || String(v);
      if (d.yaml && d.num) { const n = yNum(v); return n == null ? v : nf(n, Math.abs(n) < 10 && n % 1 ? 2 : 1) + (d.unit ? ' ' + d.unit : ''); }
      if (d.yaml) return v;
      return nf(v, d.d) + ' ' + d.unit;
    };
    const numOf = v => d.yaml ? yNum(v) : v;
    let diff, detail = '';
    if (d.num) {
      const tol = tolOf(d.tol), nums = items.map(x => ({ f: x.f, n: numOf(x.v) })).filter(x => x.n != null);
      const lo = nums.reduce((a, b) => b.n < a.n ? b : a), hi = nums.reduce((a, b) => b.n > a.n ? b : a);
      diff = hi.n - lo.n > tol + 1e-9;
      if (diff) detail = show(lo.f === hi.f ? null : items.find(x => x.f === lo.f).v) + ' (' + (lo.f.name || lo.f.fileName) + TX(') bis ', ') to ') + show(items.find(x => x.f === hi.f).v) + ' (' + (hi.f.name || hi.f.fileName) + TX('), Abweichung ', '), difference ') + nf(hi.n - lo.n, 1) + (d.unit ? ' ' + d.unit : '') + (tol ? TX(', erlaubt ', ', allowed ') + nf(tol, 1) : '');
    } else {
      const key = v => d.en ? String(Math.round(v)) : String(v).toLowerCase().trim();
      const groups = {};
      for (const x of items) (groups[key(x.v)] = groups[key(x.v)] || { v: x.v, fs: [] }).fs.push(x.f.name || x.f.fileName);
      const gs = Object.values(groups);
      diff = gs.length > 1;
      if (diff) detail = gs.map(g => show(g.v) + ' (' + shortList(g.fs) + ')').join(' · ');
    }
    const disp = cars.map(car => {
      const fs = car.f.files || [car.f];
      const vs = fs.map(f => fc.find(x => x.f === f)).filter(Boolean).map(x => x.c[d.key]).filter(v => v != null);
      if (!vs.length) return TX('nicht erfasst', 'not recorded');
      const u = [...new Set(vs.map(v => show(v)))];
      if (u.length === 1) return u[0];
      if (d.num) { const ns = vs.map(numOf); return show(vs[ns.indexOf(Math.min(...ns))]) + ' – ' + show(vs[ns.indexOf(Math.max(...ns))]); }
      return TX('gemischt', 'mixed');
    });
    rows.push({ label: TR(d.label), disp, diff, delta: detail, missing: items.length < raw.length });
  }
  return rows;
}

function checks(cars, S, wMin, wMax, winFallback, raw) {
  const C = [], issues = [];
  const add = (lvl, txt, short) => { C.push({ lvl, txt }); if (short && (lvl === 'err' || lvl === 'warn')) issues.push(short); };
  if (cars.length < 2) add('info', TX('Lade mindestens zwei Sessions, um Autos zu vergleichen.', 'Load at least two sessions to compare cars.'));
  const tn = f => f.track + (f.trackCfg ? ' – ' + f.trackCfg : '');
  const tg = {}; for (const f of raw) (tg[f.trackId + '|' + f.trackCfg] = tg[f.trackId + '|' + f.trackCfg] || { n: tn(f), fs: [] }).fs.push(f.name || f.fileName);
  const tgs = Object.values(tg);
  if (tgs.length > 1) add('err', TX('Unterschiedliche Strecken oder Layouts: ', 'Different tracks or layouts: ') + tgs.map(g => g.n + ' (' + shortList(g.fs) + ')').join(' · ') + TX('. Die Auswertung läuft trotzdem, ist aber nicht aussagekräftig.', '. The analysis still runs but is not meaningful.'), TX('Strecke', 'Track'));
  else if (raw.length) add('ok', TX('Gleiche Strecke in allen ' + raw.length + ' Dateien: ', 'Same track in all ' + raw.length + ' files: ') + tgs[0].n);
  let rows = [];
  if (cars.length > 1) {
    if (winFallback) add('err', TX('Die Stints haben keine gemeinsamen Stintrunden. Verglichen wird deshalb über alle gewerteten Runden – unterschiedliches Reifenalter verfälscht das Ergebnis.', 'The stints share no common stint laps, so all counted laps are compared – different tyre age skews the result.'), TX('Stintrunden', 'Stint laps'));
    const few = cars.filter(c => c.n < S.minLaps);
    if (few.length) add('err', TX('Zu wenige gewertete Runden (Minimum ' + S.minLaps + '): ', 'Too few counted laps (minimum ' + S.minLaps + '): ') + few.map(c => c.f.label + ' (' + c.n + ')').join(', ') + TX('. Die Werte sind statistisch wackelig.', '. The values are statistically shaky.'), TX('Rundenzahl', 'Lap count'));
    else if (S.window === 'common' && !winFallback && wMax !== Infinity) add('ok', TX('Verglichen werden nur Stintrunden ' + wMin + '–' + wMax + ' bei allen Autos (gleiches Reifenalter).', 'Only stint laps ' + wMin + '–' + wMax + ' are compared for all cars (same tyre age).'));
    const lost = cars.filter(c => c.okBeforeWin && c.n / c.okBeforeWin < 0.7);
    if (lost.length) add('warn', TX('Stintlängen weichen stark ab – durch das gemeinsame Fenster fallen Runden weg bei: ', 'Stint lengths differ a lot – the common window drops laps for: ') + lost.map(c => c.f.label + ' (' + c.n + TX(' von ', ' of ') + c.okBeforeWin + ')').join(', '), TX('Stintlänge', 'Stint length'));
  }
  if (raw.length > 1) {
    rows = conditionRows(cars, S, raw);
    const dif = rows.filter(r => r.diff);
    for (const r of dif) add('warn', TX('Unterschiedlich – ', 'Different – ') + r.label + ': ' + r.delta, r.label);
    const miss = rows.filter(r => !r.diff && r.missing);
    if (miss.length) add('info', TX('Nicht in allen Dateien erfasst: ', 'Not recorded in every file: ') + miss.map(r => r.label).join(', ') + '.');
    if (rows.length && !dif.length) add('ok', TX('Alle ' + rows.length + ' geprüften Bedingungen sind gleich (Temperaturen, Wetter, Uhrzeit, Strecke, Version …).', 'All ' + rows.length + ' checked conditions are the same (temperatures, weather, time of day, track, build …).'));
    if (!rows.length) add('info', TX('Keine Wetter- oder Streckenbedingungen in den Daten gefunden.', 'No weather or track conditions found in the data.'));
  }
  if (cars.length > 1) {
    const fs = cars.filter(c => c.fuelStart0 != null).map(c => c.fuelStart0);
    if (fs.length > 1 && Math.max(...fs) - Math.min(...fs) > 10) add('warn', TX('Sprit zu Beginn des Vergleichsfensters weicht um ', 'Fuel at the start of the comparison window differs by ') + nf(Math.max(...fs) - Math.min(...fs), 0) + ' l: ' + cars.map(c => c.f.label + ' ' + nf(c.fuelStart0, 0) + ' l').join(' · ') + TX('. Das leichtere Auto ist im Vorteil – möglichst mit gleicher Spritmenge testen.', '. The lighter car has an advantage – test with the same fuel load if possible.'), TX('Startsprit', 'Start fuel'));
    const ds = raw.map(f => f.date).filter(Boolean);
    if (ds.length > 1 && Math.max(...ds) - Math.min(...ds) > 7 * 864e5) { const dd = Math.round((Math.max(...ds) - Math.min(...ds)) / 864e5); add('warn', TX('Die Aufnahmen liegen ' + dd + ' Tage auseinander – BoP oder Fahrzeugphysik könnten sich geändert haben.', 'The recordings are ' + dd + ' days apart – BoP or car physics may have changed.'), TX('Aufnahmedatum', 'Recording date')); }
    const cn = cars.map(c => c.f.car); if (new Set(cn).size < cn.length) add('info', TX('Mehrere Sessions desselben Autos geladen – jede Session wird einzeln verglichen.', 'Several sessions of the same car loaded – each session is compared on its own.'));
  }
  const noW = cars.filter(c => !c.wear);
  if (noW.length) add('info', TX('Kein Reifenverschleiß in den Daten gefunden für: ', 'No tyre wear found in the data for: ') + noW.map(c => c.f.label).join(', ') + TX('. Weder die Reifen-Telemetrie noch die Setup-Daten der Datei enthalten einen gemessenen Profilstand.', '. Neither the tyre telemetry nor the setup data of the file contain a measured tread value.'));
  const order = { err: 0, warn: 1, ok: 2, info: 3 };
  C.sort((a, b) => order[a.lvl] - order[b.lvl]);
  return { list: C, issues, rows };
}

// ----- corner analysis: strengths & weaknesses per car -----
function avgTrace(c) {
  const L = c.f.laps.filter((l, i) => c.st[i] === 'ok' && l.spd && l.spd.length === NB && l.tim && l.tim.length === NB);
  if (!L.length) return null;
  const spd = new Array(NB).fill(0), tim = new Array(NB).fill(0);
  for (const l of L) for (let i = 0; i < NB; i++) { spd[i] += l.spd[i] / L.length; tim[i] += l.tim[i] / L.length; }
  return { spd, tim, lapT: mean(L.map(l => l.time)), vmaxAvg: mean(L.map(l => l.vmax)), vmax: Math.max(...L.map(l => l.vmax)), n: L.length };
}
const wrap = i => ((i % NB) + NB) % NB;
function cornerAnalysis(cars) {
  if (new Set(cars.map(c => c.f.trackId + '|' + c.f.trackCfg)).size > 1) return { error: TX('Unterschiedliche Strecken – keine Kurvenanalyse möglich.', 'Different tracks – no corner analysis possible.') };
  const tr = cars.map(avgTrace), ok = tr.filter(Boolean);
  if (!ok.length) return { error: TX('Keine gewerteten Runden mit Speed-Daten.', 'No counted laps with speed data.') };
  const raw = new Array(NB).fill(0); ok.forEach(t => t.spd.forEach((v, i) => raw[i] += v / ok.length));
  const r = raw.map((_, i) => { let s = 0; for (let d = -2; d <= 2; d++) s += raw[wrap(i + d)]; return s / 5; });
  const K = 6, apex = [];
  for (let i = 0; i < NB; i++) {
    let isMin = true;
    for (let d = -K; d <= K && isMin; d++) if (d && r[wrap(i + d)] < r[i]) isMin = false;
    if (!isMin) continue;
    let mb = 0, ma = 0; for (let d = 1; d <= 40; d++) { mb = Math.max(mb, r[wrap(i - d)]); ma = Math.max(ma, r[wrap(i + d)]); }
    if (Math.min(mb, ma) - r[i] < 12) continue;
    if (apex.length && i - apex.at(-1) <= K) { if (r[i] < r[apex.at(-1)]) apex[apex.length - 1] = i; continue; }
    apex.push(i);
  }
  if (apex.length > 1 && apex[0] + NB - apex.at(-1) <= K) apex.pop();
  if (!apex.length) return { error: TX('Keine Kurven erkannt.', 'No corners detected.') };
  const n = apex.length;
  const mid = (a, b) => { if (b <= a) b += NB; return wrap(Math.floor((a + b) / 2)); };
  const secT = (t, s, e) => e > s ? t.tim[e] - t.tim[s] : (t.lapT - t.tim[s]) + t.tim[e];
  const corners = apex.map((a, j) => {
    const s = mid(apex[wrap(j - 1 + n) % n], a), e = mid(a, apex[(j + 1) % n]);
    const v = r[a], cls = v < 110 ? 0 : v < 170 ? 1 : 2;
    const per = tr.map(t => {
      if (!t) return null;
      let vmin = Infinity, vin = 0;
      for (let d = -3; d <= 3; d++) vmin = Math.min(vmin, t.spd[wrap(a + d)]);
      for (let i = s; i !== a; i = wrap(i + 1)) vin = Math.max(vin, t.spd[i]);
      return { vmin, vin, t: secT(t, s, e) };
    });
    const ts = per.filter(Boolean).map(p => p.t), best = Math.min(...ts), worst = Math.max(...ts);
    per.forEach(p => { if (p) p.d = p.t - best; });
    return { n: j + 1, bin: a, pos: (a + 0.5) / NB, v, cls, per, spread: worst - best };
  });
  // per car summary
  const CLS = [TX('Langsame Kurven (unter 110 km/h)', 'Slow corners (below 110 km/h)'), TX('Mittelschnelle Kurven (110–170 km/h)', 'Medium corners (110–170 km/h)'), TX('Schnelle Kurven (über 170 km/h)', 'Fast corners (above 170 km/h)')];
  const classSum = CLS.map((label, k) => {
    const cs = corners.filter(c => c.cls === k);
    if (!cs.length) return null;
    const sums = tr.map((t, ci) => t ? cs.reduce((s, c) => s + c.per[ci].t, 0) : null);
    const b = Math.min(...sums.filter(v => v != null));
    return { label, count: cs.length, d: sums.map(v => v == null ? null : v - b) };
  }).filter(Boolean);
  const cars2 = cars.map((c, ci) => {
    const t = tr[ci]; if (!t) return null;
    const strong = corners.filter(k => k.per.filter(Boolean).length > 1 && k.per[ci].d < 0.005 && k.spread >= 0.03).map(k => k.n);
    const weak = corners.filter(k => k.per.filter(Boolean).length > 1 && k.spread >= 0.03 && Math.abs(k.per[ci].t - Math.max(...k.per.filter(Boolean).map(p => p.t))) < 0.005).map(k => k.n);
    return { vmaxAvg: t.vmaxAvg, vmax: t.vmax, strong, weak, n: t.n };
  });
  return { corners, classSum, cars: cars2 };
}

function mergeGroup(fs, car) {
  let n = 0, so = 0;
  const laps = [], stints = [];
  for (const f of fs) {
    const ids = {};
    for (const s of f.stints) { ids[s.id] = ++so; stints.push({ ...s, id: so, file: f.fileName }); }
    for (const l of f.laps) laps.push({ ...l, n: ++n, fn: f.fileName, on: l.n, key: f.fileName + ':' + l.n, stint: l.stint ? ids[l.stint] : 0 });
  }
  const f0 = fs[0];
  return {
    merged: fs.length > 1, files: fs, car, fileName: fs.length > 1 ? fs.length + ' Dateien' : f0.fileName,
    track: f0.track, trackCfg: f0.trackCfg, trackId: f0.trackId, trackLenKm: f0.trackLenKm,
    tankL: (fs.find(f => f.tankL) || {}).tankL, tread: f0.tread, cond: f0.cond,
    date: Math.max(...fs.map(f => f.date || 0)) || null, laps, stints
  };
}


// ----- race model: any race length, from a short sprint to a 24-hour race -----
// car: metrics() of a session (a, b, ageMin, maxAge, fpl, sd, n). ev: { min, pitLane, tank, rate, reserve }
// with the tank (l) and refuel rate (l/s) of this car and the fuel reserve in laps.

// Lap time at a stint lap: the test-stint model a + b × stint lap, held at the edges of the stint laps
// that were actually driven (no extrapolation). Each stop resets it (full tank, fresh tyres).
function lapAt(car, age) {
  const lo = car.ageMin || 1, hi = Math.max(car.maxAge || 1, lo);
  return car.a + car.b * Math.min(Math.max(age, lo), hi);
}
const up1 = x => Math.ceil(x * 10 - 1e-9) / 10; // litres, rounded up to 0.1

// A race over L laps. Stops: as few as the tank allows, stints as equal as possible.
// Fuel: every stint ends with `reserve` laps of fuel left, so does the race.
// Total pit time = stops × pit lane loss + all refuelled litres ÷ refuel rate; it counts in `time`, the time at
// the flag that the recommendation ranks by. Without fuel data: no stops.
function raceForLaps(car, ev, L) {
  const f = car.fpl, R = Math.max(0, ev.reserve || 0), lane = Math.max(0, ev.pitLane || 0);
  const hasFuel = f > 0 && ev.tank > 0 && ev.rate > 0;
  const maxStint = hasFuel ? Math.floor(ev.tank / f - R + 1e-9) : Infinity;
  if (maxStint < 1) return null; // one tank does not cover a lap plus the reserve
  const stops = Number.isFinite(maxStint) ? Math.ceil(L / maxStint) - 1 : 0;
  const fuel = hasFuel ? (L + R) * f : NaN, added = hasFuel ? Math.max(0, fuel - ev.tank) : 0;
  const k = stops + 1, base = Math.floor(L / k), extra = L % k;
  let drive = 0;
  for (let s = 0; s < k; s++) for (let a = 1, len = base + (s < extra ? 1 : 0); a <= len; a++) drive += lapAt(car, a);
  const pitTime = stops * lane + (stops ? added / ev.rate : 0);
  return {
    laps: L, stops, time: drive + pitTime, drive, pitTime, hasFuel, maxStint,
    fuel: up1(fuel), start: stops ? ev.tank : up1(fuel), add: stops ? up1(added / stops) : 0
  };
}

// Timed race of ev.min minutes with a leader-style finish: the lap in progress when time runs out
// is completed. Returns the plan for the number of laps this car completes.
function raceSim(car, ev) {
  const D = (ev.min || 0) * 60;
  if (!(D > 0) || !(lapAt(car, 1) > 0) || !raceForLaps(car, ev, 1)) return null;
  // the time for L laps grows with L: find the first L that finishes at or after D
  let lo = 1, hi = 1;
  while (raceForLaps(car, ev, hi).time < D) hi *= 2;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (raceForLaps(car, ev, mid).time < D) lo = mid + 1; else hi = mid; }
  return raceForLaps(car, ev, lo);
}

// Recommendation for an event. entries: [{ car: metrics, ev, rank }], ev per car (its tank and refuel rate),
// rank = the user's driveability ranking (1 = best; empty = not ranked).
//  1. every car's own timed race: laps, stops, fuel (the race plan);
//  2. all cars over the same distance – the most laps any car completes – ranked by the time at the
//     flag, so pace, tyre wear and fuel burn over the stint, and the stops all count;
//  3. too close to call: a gap within the measurement uncertainty of the pace (standard error of the
//     counted laps × laps, both cars combined). If all cars of that group are ranked, the best rank wins;
//     among equal best ranks, or when a car of the group is not ranked, the most consistent car.
function decide(entries) {
  const res = entries.map(({ car, ev, rank }) => ({ c: car, ev, rank: Number.isInteger(rank) && rank > 0 ? rank : null, sim: raceSim(car, ev) })).filter(r => r.sim);
  if (!res.length) return null;
  const N = Math.max(...res.map(r => r.sim.laps));
  for (const r of res) {
    r.atN = raceForLaps(r.c, r.ev, N);
    r.unc = r.c.n > 1 ? N * r.c.sd / Math.sqrt(r.c.n) : 0;
  }
  res.sort((x, y) => x.atN.time - y.atN.time);
  const lead = res[0];
  for (const r of res) { r.gap = r.atN.time - lead.atN.time; r.tol = Math.sqrt(lead.unc ** 2 + r.unc ** 2); }
  const close = res.filter(r => r.gap <= r.tol);
  if (close.length < 2) return { res, win: lead, lead, close: null, best: null, by: null, laps: N };
  // The rank counts only when every close car is ranked (an unranked car is not "worse" than a ranked one).
  // best = the close cars with the best rank; among them the smallest spread wins (the faster one on a tie).
  // by: 'rank' = the rank alone decided, 'rank-sd' = equal best ranks, then the spread, 'sd' = the spread alone.
  const ranked = close.every(r => r.rank), top = ranked ? Math.min(...close.map(r => r.rank)) : null;
  const best = ranked ? close.filter(r => r.rank === top) : close;
  const win = best.reduce((a, b) => b.c.sd < a.c.sd ? b : a);
  const by = !ranked ? 'sd' : best.length === 1 ? 'rank' : 'rank-sd';
  return { res, win, lead, close, best: by === 'rank-sd' ? best : null, by, laps: N };
}

const API = {
  NSEG, NB, CORNERS, COND_Y, STATUS, parseIbt, extractFile, analyze, mergeGroup, mainStint,
  FORMAT, median, mean, sd, linreg, tyreStats, lapAt, raceForLaps, raceSim, decide
};
if (typeof module !== 'undefined') module.exports = API; else globalThis.SLCore = API;
})();
