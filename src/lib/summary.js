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
    // Idle time needs the motor rating, as it is time spent under 25 % load.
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
