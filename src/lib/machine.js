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
  { id: "yesterday", label: "Yesterday" },
  { id: "last7", label: "Last 7 days" },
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
  INSUFFICIENT: { label: "Not enough data", tone: "idle" },
};
export const verdictOf = (standard) => STANDARD_VERDICT[standard] ?? null;

// "44.76 – 55.95" : the expected energy for the running time so far.
export const rangeValue = (p) =>
  p && p.expectedMinKwh != null && p.expectedMaxKwh != null
    ? `${p.expectedMinKwh.toFixed(2)} – ${p.expectedMaxKwh.toFixed(2)}`
    : null;
export const rangeText = (p) => {
  const v = rangeValue(p);
  return v ? `${v} kWh` : "N/A";
};
// "7.46 – 9.33 kW" : the expected input power of the motor while it runs.
export const powerRangeText = (m) =>
  m.standardKw
    ? `${m.standardKw[0].toFixed(2)} – ${m.standardKw[1].toFixed(2)} kW`
    : null;

// Sum the per-machine figures of one period for a plant-level view. Machines that have not
// run long enough for a fair verdict (or have no HP set) are left out of the comparison.
export const plantPeriod = (machines, id) => {
  const rows = machines.filter(hasEnergyMetrics).map((m) => periodOf(m, id));
  if (rows.some((r) => !r)) return null;
  const fair = rows.filter(
    (r) => r.standard && !["NO_RUN", "INSUFFICIENT"].includes(r.standard),
  );
  const sum = (k) => fair.reduce((a, r) => a + (r[k] ?? 0), 0);
  const energy = sum("energyKwh");
  const min = sum("expectedMinKwh");
  const max = sum("expectedMaxKwh");
  if (!fair.length) {
    const ran = rows.some((r) => r.runSec > 0);
    return {
      energyKwh: 0,
      expectedMinKwh: null,
      expectedMaxKwh: null,
      standard: ran ? "INSUFFICIENT" : "NO_RUN",
    };
  }
  const standard =
    energy < min ? "BELOW_RANGE" : energy > max ? "ABOVE_RANGE" : "WITHIN_RANGE";
  return { energyKwh: energy, expectedMinKwh: min, expectedMaxKwh: max, standard };
};
