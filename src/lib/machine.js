// A colour sorter is not a motor load, so it has no power factor or production output.
export const hasPowerQuality = (m) => m.type !== "sortex";

export const utilisationPct = (running, consumed) =>
  consumed > 0
    ? Math.min(100, Math.max(0, Math.round((running / consumed) * 100)))
    : null;

// Energy and standard-range figures apply to motors; a sorter only has ON/OFF and running time.
export const hasEnergyMetrics = (m) => m.type !== "sortex";

export const PERIODS = [
  { id: "today", label: "Today" },
  { id: "week", label: "This week" },
  { id: "month", label: "This month" },
  { id: "total", label: "Total" },
];

// The server's figures for one period, or null when the server did not send any.
export const periodOf = (m, id) => m.periods?.[id] ?? null;

export const STANDARD_VERDICT = {
  WITHIN_RANGE: { label: "Within range", tone: "ok" },
  BELOW_RANGE: { label: "Below range", tone: "warn" },
  ABOVE_RANGE: { label: "Above range", tone: "bad" },
  NO_RUN: { label: "Not run", tone: "idle" },
};
export const verdictOf = (standard) => STANDARD_VERDICT[standard] ?? null;

export const rangeText = (p) =>
  p && p.expectedMinKwh != null && p.expectedMaxKwh != null
    ? `${p.expectedMinKwh.toFixed(1)} – ${p.expectedMaxKwh.toFixed(1)} kWh`
    : "N/A";

// Sum the per-machine figures of one period for a plant-level view.
export const plantPeriod = (machines, id) => {
  const rows = machines.filter(hasEnergyMetrics).map((m) => periodOf(m, id));
  if (rows.some((r) => !r)) return null;
  const sum = (k) => rows.reduce((a, r) => a + (r[k] ?? 0), 0);
  const min = rows.reduce((a, r) => a + (r.expectedMinKwh ?? 0), 0);
  const max = rows.reduce((a, r) => a + (r.expectedMaxKwh ?? 0), 0);
  const energy = sum("energyKwh");
  const ran = rows.some((r) => r.runSec > 0);
  let standard = "NO_RUN";
  if (ran)
    standard =
      energy < min ? "BELOW_RANGE" : energy > max ? "ABOVE_RANGE" : "WITHIN_RANGE";
  return { energyKwh: energy, expectedMinKwh: min, expectedMaxKwh: max, standard };
};
