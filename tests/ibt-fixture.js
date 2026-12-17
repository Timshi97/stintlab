// Builds a small synthetic iRacing .ibt file for the tests: header, variable headers, session string
// and samples at 20 Hz. No real telemetry is needed (real files hold the driver's name and iRacing ID).
// Runs in Node (module.exports) and in the browser (window.IbtFixture).
(() => {
  // laps: lap times in s; fuelPerLap: litres; pitLaps: indexes of laps driven through the pit lane.
  // tyres: add carcass temperatures and hot pressures (psi) that rise by 1 °C and 0.5 psi per lap;
  // tyres = 'pit': the values change only at a pit stop (+10 °C, +5 psi per stop), as a pit-only channel does.
  // wear: add tread remaining per zone (LFwearL … RRwearR, fraction 0–1). As in iRacing it is measured only in
  // the pit stall: it changes on a pit lap, by WEAR_PER_LAP of each zone for every lap driven before that stop.
  // The car starts just before the line on a flying lap.
  // setup: the setup path as iRacing writes it (DriverSetupName), setupMod: changed in the garage after loading.
  function buildIbt({ laps, pitLaps = [], fuelPerLap = 3, fuel0 = 90, trackKm = 4, car = 'Test Car GTP', tankL = 100, tick = 20, tyres = false, wear = false, setup = null, setupMod = false }) {
    const yaml = [
      '---', 'WeekendInfo:', ' TrackName: testtrack', ' TrackID: 999', ` TrackLength: ${trackKm.toFixed(2)} km`,
      ' TrackDisplayName: Test Track', ' TrackConfigName: GP', ' TrackAirTemp: 25.00 C', ' TrackSurfaceTemp: 35.00 C',
      'DriverInfo:', ' DriverCarIdx: 0', ` DriverCarFuelMaxLtr: ${tankL.toFixed(3)}`, ' DriverCarMaxFuelPct: 1.000',
      ...(setup != null ? [` DriverSetupName: ${setup}`, ` DriverSetupIsModified: ${setupMod ? 1 : 0}`] : []),
      ' Drivers:', ' - CarIdx: 0', '   UserName: Test Driver', `   CarScreenName: ${car}`, '   CarPath: testcar', '...', ''
    ].join('\n');
    // name, type (1 bool, 2 int, 4 float, 5 double), offset in the sample
    const VARS = [['SessionTime', 5, 0], ['LapDistPct', 4, 8], ['Speed', 4, 12], ['FuelLevel', 4, 16],
      ['OnPitRoad', 1, 20], ['IsOnTrack', 1, 21], ['PlayerTrackSurface', 2, 24], ['PlayerCarMyIncidentCount', 2, 28]];
    // tyre channels: LF, RF, LR, RR – carcass temperature L, M, R (°C), then hot pressure (psi)
    const TY = ['LF', 'RF', 'LR', 'RR'];
    if (tyres) {
      TY.forEach((c, ci) => ['L', 'M', 'R'].forEach((s, si) => VARS.push([c + 'tempC' + s, 4, 32 + (ci * 3 + si) * 4, 'C'])));
      TY.forEach((c, ci) => VARS.push([c + 'pressure', 4, 80 + ci * 4, 'psi']));
    }
    const WO = tyres ? 96 : 32; // offset of the wear channels
    if (wear) TY.forEach((c, ci) => ['L', 'M', 'R'].forEach((s, si) => VARS.push([c + 'wear' + s, 4, WO + (ci * 3 + si) * 4, '%'])));
    const BUF = WO + (wear ? 48 : 0), dt = 1 / tick;
    // tread left per zone at a lap: the laps before the last pit lap reached so far are measured
    const wearAt = (lap, z) => { const stop = pitLaps.filter(p => p <= lap).pop(); return 1 - (stop == null ? 0 : stop) * WEAR_PER_LAP[z]; };
    // temperature: 80 °C + 1 per lap, +2 at L, -2 at R, rear tyres 5 °C hotter; pressure 25 psi + 0.5 per lap
    const step = lap => tyres === 'pit' ? pitLaps.filter(p => p <= lap).length * 10 : Math.max(lap, 0);
    const tyreT = (lap, ci, si) => 80 + step(lap) + (1 - si) * 2 + (ci >= 2 ? 5 : 0), tyreP = lap => 25 + 0.5 * step(lap);

    // samples: lap index -1 is the bit before the first line crossing
    const rows = [];
    let t = 0, p = 0.95, lap = -1, fuel = fuel0;
    const T = i => laps[Math.min(Math.max(i, 0), laps.length - 1)];
    while (lap < laps.length || p < 0.05) {
      const v = trackKm * 1000 / T(lap) * (1 + 0.25 * Math.cos(2 * Math.PI * 4 * p)); // four slow corners
      rows.push([t, p, v, fuel, pitLaps.includes(lap) ? 1 : 0, lap]);
      t += dt; fuel -= fuelPerLap * dt / T(lap); p += dt / T(lap);
      if (p >= 1) { p -= 1; lap++; }
    }

    const varOff = 144, infoOff = varOff + VARS.length * 144, bufOff = infoOff + yaml.length;
    const buf = new ArrayBuffer(bufOff + rows.length * BUF), dv = new DataView(buf), u8 = new Uint8Array(buf);
    const str = (off, s) => { for (let i = 0; i < s.length; i++) u8[off + i] = s.charCodeAt(i); };
    dv.setInt32(0, 2, true); dv.setInt32(8, tick, true);
    dv.setInt32(16, yaml.length, true); dv.setInt32(20, infoOff, true);
    dv.setInt32(24, VARS.length, true); dv.setInt32(28, varOff, true);
    dv.setInt32(32, 1, true); dv.setInt32(36, BUF, true); dv.setInt32(52, bufOff, true);
    dv.setBigInt64(112, 1765900000n, true); dv.setFloat64(120, 0, true); dv.setFloat64(128, t, true);
    dv.setInt32(140, rows.length, true);
    VARS.forEach(([name, type, off, unit], i) => { const o = varOff + i * 144; dv.setInt32(o, type, true); dv.setInt32(o + 4, off, true); dv.setInt32(o + 8, 1, true); str(o + 16, name); if (unit) str(o + 112, unit); });
    str(infoOff, yaml);
    rows.forEach(([tt, pp, v, f, pit, lap], i) => {
      const b = bufOff + i * BUF;
      dv.setFloat64(b, tt, true); dv.setFloat32(b + 8, pp, true); dv.setFloat32(b + 12, v, true); dv.setFloat32(b + 16, f, true);
      u8[b + 20] = pit; u8[b + 21] = 1; dv.setInt32(b + 24, 3, true); dv.setInt32(b + 28, 0, true);
      if (tyres) {
        TY.forEach((c, ci) => [0, 1, 2].forEach(si => dv.setFloat32(b + 32 + (ci * 3 + si) * 4, tyreT(lap, ci, si), true)));
        TY.forEach((c, ci) => dv.setFloat32(b + 80 + ci * 4, tyreP(lap), true));
      }
      if (wear) for (let z = 0; z < 12; z++) dv.setFloat32(b + WO + z * 4, wearAt(lap, z), true);
    });
    return buf;
  }
  // tread used per lap and zone (LF L, LF M, LF R, RF L …)
  const WEAR_PER_LAP = [0.004, 0.005, 0.006, 0.007, 0.005, 0.003, 0.008, 0.009, 0.010, 0.011, 0.009, 0.007];
  const API = { buildIbt, WEAR_PER_LAP };
  if (typeof module !== 'undefined') module.exports = API; else globalThis.IbtFixture = API;
})();
