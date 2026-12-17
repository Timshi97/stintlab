// Tests for the analysis core (web/core.js) and the shared helpers (web/shared.js).
// Node: node --test tests/*.test.js   ·   Browser: open tests/run.html from a local web server.
{
const isNode = typeof process !== 'undefined' && !!(process.versions && process.versions.node);
const { test } = isNode ? require('node:test') : globalThis;
const assert = isNode ? require('node:assert/strict') : globalThis.assert;
const SH = isNode ? require('../web/shared.js') : globalThis.SLShared;
const C = isNode ? require('../web/core.js') : globalThis.SLCore;
const { buildIbt } = isNode ? require('./ibt-fixture.js') : globalThis.IbtFixture;

SH.setLang('en');
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: expected ${b} ± ${tol}, got ${a}`);
const S = { thr: 1.0, dropFast: false, dropOff: true, dropInc: true, dropWarm: false, window: 'common', winN: 15, minLaps: 5 };
// a session as the page groups it
const group = (f, label) => Object.assign(C.mergeGroup([f], f.car), { id: label, label, name: label, slot: 0, manual: {}, stintSel: null });
const LAPS = [90.4, 90.1, 90.3, 93.6, 90.2, 90.5, 90.3, 90.6];

test('extractFile reads car, track and laps from an .ibt file', () => {
  const f = C.extractFile(buildIbt({ laps: LAPS }), 'test.ibt');
  assert.equal(f.car, 'Test Car GTP');
  assert.equal(f.track, 'Test Track');
  assert.equal(f.trackLenKm, 4);
  assert.equal(f.tankL, 100);
  assert.equal(f.laps.length, LAPS.length);
  f.laps.forEach((l, i) => near(l.time, LAPS[i], 0.02, 'lap ' + (i + 1)));
  f.laps.forEach(l => near(l.fuel, 3, 0.02, 'fuel'));
  assert.equal(f.stints.length, 1);
  assert.equal(f.fmt, C.FORMAT); // the page reads files of an older format again
});

test('extractFile reads the setup name (without folder and .sto) and whether it was modified', () => {
  const f = C.extractFile(buildIbt({ laps: LAPS, setup: 'Garage 61 - Team\\2027 S1\\ARA_27s1_ARXGTP_IMSA_Watkins_R1.1.sto', setupMod: true }), 'setup.ibt');
  assert.equal(f.setup, 'ARA_27s1_ARXGTP_IMSA_Watkins_R1.1');
  assert.equal(f.setupMod, true);
  const g = C.extractFile(buildIbt({ laps: LAPS }), 'nosetup.ibt');
  assert.equal(g.setup, '');
  assert.equal(g.setupMod, false);
});

test('parseIbt refuses files that are not telemetry', () => {
  assert.throws(() => C.parseIbt(new ArrayBuffer(20)), /too small/);
  assert.throws(() => C.parseIbt(new ArrayBuffer(400)), /Unknown file format/);
});

test('analyze drops the slow outlier and measures pace and fuel', () => {
  const f = C.extractFile(buildIbt({ laps: LAPS }), 'test.ibt');
  const A = C.analyze([group(f, 'A')], S, [f]);
  const c = A.cars[0];
  assert.equal(c.st[3], 'slow');
  assert.equal(c.n, LAPS.length - 1);
  near(c.med, 90.3, 0.02, 'median');
  near(c.fpl, 3, 0.02, 'fuel per lap');
});

test('analyze counts one stint per session (the longest by default), never two laps at the same stint lap', () => {
  const f = C.extractFile(buildIbt({ laps: [90.4, 90.1, 90.3, 120, 90.2, 90.5, 90.3, 90.6], pitLaps: [3] }), 'stints.ibt');
  assert.equal(f.stints.length, 2); // laps 1–3, stop in lap 4, laps 5–8
  assert.equal(C.mainStint(f), 2);
  const def = C.analyze([group(f, 'A')], S, [f]).cars[0];
  assert.equal(def.stintSel, 2);
  assert.deepEqual(def.st, ['stint', 'stint', 'stint', 'pit', 'ok', 'ok', 'ok', 'ok']);
  // stint 1 chosen: a lap of stint 2 switched on by hand still doesn't count, a lap of stint 1 switched off does
  const g = Object.assign(group(f, 'A'), { stintSel: 1, manual: { 'stints.ibt:6': 'in', 'stints.ibt:2': 'out' } });
  const one = C.analyze([g], { ...S, window: 'all' }, [f]).cars[0];
  assert.deepEqual(one.st, ['ok', 'man', 'ok', 'pit', 'stint', 'stint', 'stint', 'stint']);
  const ages = one.f.laps.filter((l, i) => one.st[i] === 'ok').map(l => l.age);
  assert.equal(new Set(ages).size, ages.length); // one lap per stint lap
  // a chosen stint that no longer exists falls back to the longest
  assert.equal(C.analyze([Object.assign(group(f, 'A'), { stintSel: 7 })], S, [f]).cars[0].stintSel, 2);
});

test('tread left is kept per zone (L, M, R of every tyre) from the measurement in the pit stall', () => {
  const { WEAR_PER_LAP } = isNode ? require('./ibt-fixture.js') : globalThis.IbtFixture;
  const f = C.extractFile(buildIbt({ laps: LAPS, pitLaps: [5], wear: true }), 'wear.ibt');
  assert.ok(f.hasWear);
  const w = f.stints[0].wear; // stint 1: laps 1–5, measured at the stop in lap 6
  assert.equal(w.remainZ.length, 12);
  w.remainZ.forEach((v, z) => near(v, 100 - 5 * WEAR_PER_LAP[z] * 100, 0.01, 'zone ' + z));
  near(w.remain[0], (w.remainZ[0] + w.remainZ[1] + w.remainZ[2]) / 3, 1e-9, 'LF mean of its zones');
  assert.equal(f.stints[1].wear, null); // no stop after stint 2, so nothing measured
  const c = C.analyze([group(f, 'A')], S, [f]).cars[0];
  assert.deepEqual(c.wear.remainZ, w.remainZ);
  // counted stint 2 has no measurement: the values of stint 1 are used, and marked as such
  const c2 = C.analyze([Object.assign(group(f, 'A'), { stintSel: 2 })], S, [f]).cars[0];
  assert.equal(c2.stintSel, 2);
  assert.equal(c2.wear.stint, 1);
  assert.equal(c2.wear.other, true);
  const c1 = C.analyze([Object.assign(group(f, 'A'), { stintSel: 1 })], S, [f]).cars[0];
  assert.equal(c1.wear.other, false);
});

test('extractFile reads tyre temperatures and pressures per lap; analyze sums them up per stint lap', () => {
  const f = C.extractFile(buildIbt({ laps: LAPS, tyres: true }), 'tyres.ibt');
  const l3 = f.laps[2]; // third lap: 2 °C and 1 psi above the first
  assert.deepEqual(l3.tyre.t.slice(0, 3), [84, 82, 80]); // LF: L, M, R
  near(l3.tyre.t[9], 89, 1e-9, 'RR L'); // rear 5 °C hotter, L zone +2
  near(l3.tyre.p[0], 26 * 6.894757, 0.1, 'pressure in kPa');
  const c = C.analyze([group(f, 'A')], S, [f]).cars[0];
  assert.equal(c.tyre.n, LAPS.length - 1); // the slow outlier is not counted
  assert.equal(c.tyre.ages.length, LAPS.length - 1);
  const a1 = c.tyre.ages[0];
  assert.equal(a1.age, 1);
  assert.deepEqual(a1.temp, [80, 80, 85, 85]); // mean of L, M, R per corner
  assert.equal(C.extractFile(buildIbt({ laps: LAPS }), 'none.ibt').laps[0].tyre, null);
  assert.equal(C.analyze([group(C.extractFile(buildIbt({ laps: LAPS }), 'none.ibt'), 'B')], S).cars[0].tyre, null);
});

test('tyre channels that change only at a pit stop are not taken as live data', () => {
  const f = C.extractFile(buildIbt({ laps: [90.4, 90.1, 90.3, 120, 90.2, 90.5, 90.3, 90.6], pitLaps: [3], tyres: 'pit' }), 'pit.ibt');
  assert.equal(f.stints.length, 2);
  assert.ok(f.laps.every(l => l.tyre === null), 'constant within each stint, different between stints');
  const live = C.extractFile(buildIbt({ laps: [90.4, 90.1, 90.3, 120, 90.2, 90.5, 90.3, 90.6], pitLaps: [3], tyres: true }), 'live.ibt');
  assert.ok(live.laps.filter(l => !l.pit).every(l => l.tyre && l.tyre.t && l.tyre.p));
});

test('car classes: GTP, GT3, GT4, other', () => {
  const k = ['Porsche 963 GTP', 'Ferrari 499P', 'Aston Martin Valkyrie', 'BMW M Hybrid V8', 'BMW M4 GT3', 'Porsche 911 GT3 R (992)', 'Porsche 911 GT3 Cup (992)', 'Porsche 718 Cayman GT4 Clubsport MR', 'Dallara P217', ''].map(SH.carClass);
  assert.deepEqual(k, [0, 0, 0, 0, 1, 1, 3, 2, 3, 3]);
  const cars = ['Mercedes-AMG GT4', 'Dallara P217', 'Ferrari 296 GT3', 'Cadillac V-Series.R GTP', 'BMW M4 GT3'];
  assert.deepEqual(cars.sort(SH.carOrder), ['Cadillac V-Series.R GTP', 'BMW M4 GT3', 'Ferrari 296 GT3', 'Mercedes-AMG GT4', 'Dallara P217']);
});

// race model
const car = (o = {}) => ({ a: 100, b: 0, ageMin: 1, maxAge: 30, fpl: 2, sd: 0.2, n: 10, ...o });
const ev = (o = {}) => ({ min: 30, pitLane: 30, tank: 100, rate: 2, reserve: 1, ...o });

test('raceForLaps: no stop when one tank is enough', () => {
  const r = C.raceForLaps(car(), ev(), 10);
  assert.equal(r.stops, 0);
  assert.equal(r.fuel, 22); // 10 laps + 1 lap reserve
  assert.equal(r.time, 1000);
});

test('raceForLaps: stops, refuelling and total pit time', () => {
  const r = C.raceForLaps(car(), ev(), 60);
  assert.equal(r.maxStint, 49); // 100 l / 2 l per lap, minus 1 lap reserve
  assert.equal(r.stops, 1);
  assert.equal(r.add, 22); // (60 + 1) × 2 - 100
  near(r.pitTime, 30 + 11, 1e-9, 'total pit time'); // pit lane + 22 l at 2 l/s
  near(r.time, 6000 + 41, 1e-9, 'race time'); // driving + total pit time
  const r2 = C.raceForLaps(car(), ev(), 120); // 2 stops, 142 l added
  assert.equal(r2.stops, 2);
  near(r2.pitTime, 2 * 30 + 71, 1e-9, 'total pit time, 2 stops');
  near(r2.time, r2.drive + r2.pitTime, 1e-9, 'time at the flag = driving + total pit time');
});

test('raceForLaps: the fuel reserve can cost an extra stop', () => {
  assert.equal(C.raceForLaps(car(), ev({ reserve: 0 }), 100).stops, 1);
  assert.equal(C.raceForLaps(car(), ev({ reserve: 1 }), 100).stops, 2);
});

test('lapAt holds the pace model inside the stint laps that were driven', () => {
  const c = car({ b: 0.1, ageMin: 2, maxAge: 10 });
  near(C.lapAt(c, 1), 100.2, 1e-9, 'before the window');
  near(C.lapAt(c, 5), 100.5, 1e-9, 'inside');
  near(C.lapAt(c, 40), 101, 1e-9, 'after the window');
});

test('raceSim: timed race with a leader-style finish, any length', () => {
  const noFuel = car({ fpl: NaN });
  assert.equal(C.raceSim(noFuel, ev({ min: 10.5 })).laps, 7); // 6 laps = 600 s < 630 s, the 7th is completed
  const day = ev({ min: 24 * 60 }), long = C.raceSim(car(), day);
  assert.ok(long.time >= 86400 && C.raceForLaps(car(), day, long.laps - 1).time < 86400, 'first lap that ends after 24 h');
  assert.ok(long.stops > 15);
});

test('decide: the faster car wins clearly', () => {
  const D = C.decide([{ car: car(), ev: ev() }, { car: car({ a: 100.5 }), ev: ev() }]);
  assert.equal(D.win, D.res[0]);
  assert.equal(D.close, null);
  near(D.res[1].gap, 0.5 * D.laps, 1e-6, 'gap at the flag');
});

test('decide: stops count – the faster car with an extra stop loses', () => {
  const thirsty = { car: car({ fpl: 10 }), ev: ev({ min: 20, reserve: 0 }) }, frugal = { car: car({ a: 100.3 }), ev: ev({ min: 20 }) };
  const D = C.decide([thirsty, frugal]);
  assert.equal(D.win.c, frugal.car);
  assert.equal(D.win.sim.stops, 0);
});

test('decide: within the measurement uncertainty the more consistent car wins', () => {
  const D = C.decide([{ car: car({ sd: 0.5, n: 4 }), ev: ev() }, { car: car({ a: 100.05, sd: 0.1, n: 4 }), ev: ev() }]);
  assert.ok(D.close);
  assert.equal(D.win.c.sd, 0.1);
  assert.equal(D.by, 'sd');
});

test('decide: within the measurement uncertainty the better driveability rank wins, before consistency', () => {
  const nervous = { car: car({ sd: 0.5, n: 4 }), ev: ev(), rank: 1 }, steady = { car: car({ a: 100.05, sd: 0.1, n: 4 }), ev: ev(), rank: 2 };
  const D = C.decide([nervous, steady]);
  assert.ok(D.close);
  assert.equal(D.win.c, nervous.car);
  assert.equal(D.by, 'rank');
  // equal ranks: the smaller spread among them
  const E = C.decide([{ ...nervous, rank: 2 }, steady]);
  assert.equal(E.by, 'rank-sd');
  assert.equal(E.win.c, steady.car);
  assert.equal(E.best.length, 2);
  // a close car without a rank: the rank does not count, consistency decides
  const P = C.decide([nervous, { ...steady, rank: null }]);
  assert.equal(P.by, 'sd');
  assert.equal(P.win.c, steady.car);
  // A and B share the best rank, C (ranked worse) has the smallest spread: A wins on spread among A and B
  const A = { car: car({ sd: 0.3, n: 4 }), ev: ev(), rank: 1 }, B = { car: car({ a: 100.02, sd: 0.5, n: 4 }), ev: ev(), rank: 1 },
    Cc = { car: car({ a: 100.04, sd: 0.1, n: 4 }), ev: ev(), rank: 2 };
  const T = C.decide([A, B, Cc]);
  assert.equal(T.close.length, 3);
  assert.equal(T.by, 'rank-sd');
  assert.equal(T.win.c, A.car);
  assert.deepEqual(T.best.map(r => r.c), [A.car, B.car]);
  // a rank that is not a whole number ≥ 1 (e.g. from an edited session file) is ignored
  assert.equal(C.decide([{ ...nervous, rank: '<b>' }, steady]).res.find(r => r.c === nervous.car).rank, null);
  // a clearly faster car wins whatever the ranking
  const D2 = C.decide([{ car: car(), ev: ev(), rank: 2 }, { car: car({ a: 100.5 }), ev: ev(), rank: 1 }]);
  assert.equal(D2.win, D2.res[0]);
  assert.equal(D2.res[0].rank, 2);
});

test('shared formatting: fuel per lap and lap time', () => {
  assert.equal(SH.fuelLap(3.2, 58), '3.20 l (5.52 %)');
  assert.equal(SH.fuelLap(NaN, 58), '–');
  assert.equal(SH.lt(93.533), '1:33.533');
});
}
