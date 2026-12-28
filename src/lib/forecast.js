// Drag one machine to a target load %; every machine scales by the same factor, capped at 100 %.

export const MIN_LOAD = 1;
export const MAX_LOAD = 100;

export const clampLoad = (v) => Math.min(MAX_LOAD, Math.max(MIN_LOAD, v));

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

export const NO_LOAD_RATIO = 0.3;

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
