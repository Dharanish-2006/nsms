import { hasEnergyMetrics } from "./machine";

// Today's figures for the whole plant, averaged per machine so they stay readable
// (adding every machine's hours together gives numbers longer than a day). The colour
// sorter has no power data, so it only counts towards the average run time.
export function allMachinesSummary(machines) {
  let runSec = 0;
  let kwh = 0;
  let pfWeight = 0;
  let pfSum = 0;
  let kvaSum = 0;
  let kvaN = 0;
  let idleSec = 0;
  let idleN = 0;
  for (const m of machines) {
    runSec += m.todaySec || 0;
    if (!hasEnergyMetrics(m)) continue;
    const e = m.periods?.today?.energyKwh ?? m.todayRunKwh ?? 0;
    kwh += e;
    if (m.avgPfRun > 0) {
      const w = e > 0 ? e : 1e-6;
      pfSum += m.avgPfRun * w;
      pfWeight += w;
    }
    if (m.todayAvgKva > 0) {
      kvaSum += m.todayAvgKva;
      kvaN += 1;
    }
    // Idle time needs the motor rating, as it is time spent up to 10 % load.
    if (m.ratedKw > 0) {
      idleSec += m.todayIdleSec || 0;
      idleN += 1;
    }
  }
  return {
    kwh,
    avgRunSec: machines.length ? runSec / machines.length : 0,
    avgPf: pfWeight > 0 ? pfSum / pfWeight : null,
    avgKva: kvaN > 0 ? kvaSum / kvaN : null,
    avgIdleSec: idleN > 0 ? idleSec / idleN : null,
  };
}

// The same five figures for any report period, from the analytics machine rows.
// Energy, power factor, kVA and idle time cover motors only; run time counts every machine.
export function periodSummary(rows = []) {
  const motors = rows.filter(hasEnergyMetrics);
  let pfSum = 0;
  let pfWeight = 0;
  let kvaSum = 0;
  let kvaN = 0;
  let idleSec = 0;
  let idleN = 0;
  for (const r of motors) {
    if (r.avgPf > 0) {
      const w = r.kwh > 0 ? r.kwh : 1e-6;
      pfSum += r.avgPf * w;
      pfWeight += w;
    }
    if (r.avgKva > 0) {
      kvaSum += r.avgKva;
      kvaN += 1;
    }
    if (r.ratedKw > 0) {
      idleSec += r.idleSec || 0;
      idleN += 1;
    }
  }
  return {
    kwh: motors.reduce((s, r) => s + (r.kwh || 0), 0),
    avgRunSec: rows.length
      ? rows.reduce((s, r) => s + (r.runSec || 0), 0) / rows.length
      : 0,
    avgPf: pfWeight > 0 ? pfSum / pfWeight : null,
    avgKva: kvaN > 0 ? kvaSum / kvaN : null,
    avgIdleSec: idleN > 0 ? idleSec / idleN : null,
  };
}
