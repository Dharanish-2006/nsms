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

/** Share of the rated kW a motor draws just to turn, with no work (typically 25 to 35 %). */
export const NO_LOAD_RATIO = 0.3;

/**
 * Estimated running kW and kWh for a machine at `loadPct`, as a range.
 * One end assumes energy follows load in a straight line. The other keeps the fixed no-load
 * draw, which does not change with load: raising a light load then costs less than the straight
 * line says, and lowering it saves less. `kwhLow` and `kwhHigh` are the two ends in order.
 */
export function forecastFor(machine, loadPct) {
  const ratio = machine.avgLoadPct > 0 ? loadPct / machine.avgLoadPct : 0;
  const straight = machine.avgRunKw * ratio;
  const fixed = Math.min(NO_LOAD_RATIO * (machine.ratedKw ?? 0), 0.9 * machine.avgRunKw);
  const withFixed =
    machine.avgLoadPct > 0 ? fixed + (machine.avgRunKw - fixed) * ratio : 0;
  const h = machine.runHours;
  return {
    kw: straight,
    kwh: straight * h,
    kwhLow: Math.min(straight, withFixed) * h,
    kwhHigh: Math.max(straight, withFixed) * h,
  };
}

export const baselineKwh = (m) => m.avgRunKw * m.runHours;

export function totals(machines, loads) {
  let before = 0;
  let afterLow = 0;
  let afterHigh = 0;
  for (const m of machines) {
    const f = forecastFor(m, loads[m.machineId].loadPct);
    before += baselineKwh(m);
    afterLow += f.kwhLow;
    afterHigh += f.kwhHigh;
  }
  return {
    before,
    afterLow,
    afterHigh,
    deltaLow: afterLow - before,
    deltaHigh: afterHigh - before,
  };
}
