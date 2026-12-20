import { hasEnergyMetrics } from "./machine";

// Today's combined figures for every machine in the plant. The colour sorter has no
// power data, so it only adds to running time.
export function allMachinesSummary(machines, alerts, dayStartMs) {
  let runSec = 0;
  let kwh = 0;
  let pfWeight = 0;
  let pfSum = 0;
  let peak = null;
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
    if (m.maxDemandKva > 0 && (!peak || m.maxDemandKva > peak.kva)) {
      peak = { kva: m.maxDemandKva, name: m.name };
    }
  }
  const raised = alerts.filter((a) => a.since >= dayStartMs).length;
  return {
    kwh,
    runSec,
    avgRunSec: machines.length ? runSec / machines.length : 0,
    avgPf: pfWeight > 0 ? pfSum / pfWeight : null,
    peak,
    activeAlerts: alerts.filter((a) => a.status === "active").length,
    alertsToday: raised,
  };
}
