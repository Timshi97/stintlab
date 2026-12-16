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

test('analyze counts every stint; a lap switched on by hand always counts', () => {
  const f = C.extractFile(buildIbt({ laps: [90.4, 90.1, 90.3, 120, 90.2, 90.5, 90.3, 90.6], pitLaps: [3] }), 'stints.ibt');
  assert.equal(f.stints.length, 2);
  const all = C.analyze([group(f, 'A')], S, [f]).cars[0];
  assert.deepEqual(all.st, ['ok', 'ok', 'ok', 'pit', 'ok', 'ok', 'ok', 'ok']);
  const g = Object.assign(group(f, 'A'), { stintSel: 1, manual: { 'stints.ibt:6': 'in' } }); // only stint 1, plus lap 6 by hand
  const one = C.analyze([g], { ...S, window: 'all' }, [f]).cars[0];
  assert.deepEqual(one.st, ['ok', 'ok', 'ok', 'pit', 'stint', 'ok', 'stint', 'stint']);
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

test('raceForLaps: stops, refuelling and pit window', () => {
  const r = C.raceForLaps(car(), ev(), 60);
  assert.equal(r.maxStint, 49); // 100 l / 2 l per lap, minus 1 lap reserve
  assert.equal(r.stops, 1);
  assert.equal(r.add, 22); // (60 + 1) × 2 - 100
  near(r.stopTime, 30 + 11, 1e-9, 'stop time');
  near(r.time, 6000 + 41, 1e-9, 'race time');
  assert.deepEqual(r.win, [11, 49]);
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
});

test('shared formatting: fuel per lap and lap time', () => {
  assert.equal(SH.fuelLap(3.2, 58), '3.20 l (5.52 %)');
  assert.equal(SH.fuelLap(NaN, 58), '–');
  assert.equal(SH.lt(93.533), '1:33.533');
});
}
