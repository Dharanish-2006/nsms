// Production Forecast arithmetic (the page only draws the result).
//
// Starting point: each motor's average load % over last month. The user drags one machine to a
// target %; every machine gets the same scaling factor, target / (that machine's last-month load),
// and stops at 100 %. Energy follows load in a straight line: kW at the new load is last month's
// average running kW times (new load / old load), over last month's running hours.

export const MIN_LOAD = 1;
export const MAX_LOAD = 100;

export const clampLoad = (v) => Math.min(MAX_LOAD, Math.max(MIN_LOAD, v));

/** { [machineId]: { loadPct, capped } } for a drag of `selectedId` to `target` %. */
export function scaleLoads(machines, selectedId, target) {
  const sel = machines.find((m) => m.machineId === selectedId);
  const out = {};
  const factor = sel && sel.avgLoadPct > 0 ? clampLoad(target) / sel.avgLoadPct : 1;
  for (const m of machines) {
    const raw = m.avgLoadPct * factor;
    out[m.machineId] = {
      loadPct: Math.min(MAX_LOAD, raw),
      capped: raw > MAX_LOAD,
    };
  }
  return out;
}

/** Estimated running kW, kWh and industrial-standard verdict for a machine at `loadPct`. */
export function forecastFor(machine, loadPct) {
  const kw =
    machine.avgLoadPct > 0 ? (machine.avgRunKw * loadPct) / machine.avgLoadPct : 0;
  // The standard is worked out at the average load, so it moves with the load being tried.
  const k = machine.avgLoadPct > 0 ? loadPct / machine.avgLoadPct : 1;
  let status = "within";
  if (kw < machine.expectedMinKw * k) status = "below";
  else if (kw > machine.expectedMaxKw * k) status = "above";
  return { kw, kwh: kw * machine.runHours, status };
}

export const baselineKwh = (m) => m.avgRunKw * m.runHours;

export function totals(machines, loads) {
  let before = 0;
  let after = 0;
  for (const m of machines) {
    before += baselineKwh(m);
    after += forecastFor(m, loads[m.machineId].loadPct).kwh;
  }
  return { before, after, delta: after - before };
}

export const STATUS_LABEL = {
  below: "Below range",
  within: "Within range",
  above: "Above range",
};
