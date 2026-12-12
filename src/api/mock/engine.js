import { ApiError } from "../client";
import { sortAlerts } from "../../lib/alerts";
import { PARAMS } from "../../lib/params";
import { evaluate } from "./alertEngine";
import { createInitial, MACHINES, PLANTS, tick } from "./sim";
import { load, save } from "./storage";

const TH_KEY = "rmm.mock.thresholds";
const PH_KEY = "rmm.mock.phones";
const DETAILS_KEY = "rmm.mock.details";
const RATING_KEY = "rmm.mock.ratings";

const DEFAULT_THRESHOLDS = [
  { id: "t1", param: "overVoltage", machineId: "all", limit: 250 },
  { id: "t2", param: "underVoltage", machineId: "all", limit: 200 },
  { id: "t3", param: "overCurrent", machineId: "all", limit: 10 },
  { id: "t4", param: "motorOverload", machineId: "all", limit: 100 },
  { id: "t5", param: "noPaddyRunning", machineId: "all", limit: 30 },
];
const DEFAULT_PHONES = [
  { id: "p1", digits: "9000000001", label: "Primary contact" },
  { id: "p2", digits: "9000000002", label: "Maintenance" },
];

let machines = null;
let lastTick = 0;
let alertMap = new Map();

export const plants = () => [...PLANTS];
export function renamePlant(name, newName) {
  const next = newName.trim().replace(/\s+/g, " ");
  if (!next) throw new ApiError("Enter a plant name.", 422);
  if (PLANTS.some((p) => p.toLowerCase() === next.toLowerCase() && p !== name))
    throw new ApiError("A plant with this name already exists.", 409);
  const i = PLANTS.indexOf(name);
  if (i === -1) throw new ApiError("Plant not found.", 404);
  PLANTS[i] = next;
  MACHINES.forEach((d) => {
    if (d.plant === name) d.plant = next;
  });
  machines?.forEach((m) => {
    if (m.def.plant === name) m.def.plant = next;
  });
  return { name: next };
}
export const getThresholds = () =>
  load(TH_KEY, DEFAULT_THRESHOLDS).filter((t) => t.param in PARAMS);
export const setThresholds = (list) => save(TH_KEY, list);
export const getPhones = () => load(PH_KEY, DEFAULT_PHONES);
export const setPhones = (list) => save(PH_KEY, list);

function snapshot(m) {
  return {
    id: m.def.id,
    name: m.def.name,
    plant: m.def.plant,
    type: m.def.type,
    ratedKw: m.def.ratedKw,
    on: m.on,
    updatedAt: m.updatedAt,
    kw: m.kw,
    pf: m.pf,
    kvar: m.kvar,
    kva: m.kva,
    current: m.current,
    voltage: 230,
    loadFactor: m.loadFactor,
    totalKwh: m.totalKwh,
    totalKvarh: m.totalKvarh,
    totalKvah: m.totalKvah,
    runKwh: m.runKwh,
    todayRunKwh: m.hourlyKwh.reduce((a, b) => a + b, 0),
    runStart: m.runStart,
    lastStop: m.lastStop,
    runSec: m.runSec,
    todaySec: m.todaySec,
    totalRuntimeSec: m.totalRuntimeSec,
    avgPfRun: m.pfRunN ? m.pfRunSum / m.pfRunN : null,
    hourlyKwh: m.hourlyKwh,
    hourOn: m.hourOn,
  };
}

export function reevaluate(now = Date.now()) {
  if (!machines) return;
  alertMap = evaluate(machines.map(snapshot), getThresholds(), alertMap, now);
}

export function advance(now = Date.now()) {
  if (!machines) {
    const ratings = load(RATING_KEY, {});
    const details = load(DETAILS_KEY, {});
    machines = MACHINES.map((d) =>
      createInitial(
        { ...d, ...details[d.id], ...(ratings[d.id] ? { ratedKw: ratings[d.id] } : {}) },
        now,
      ),
    );
    lastTick = now;
  }
  const dt = Math.min((now - lastTick) / 1000, 10);
  if (dt >= 1) {
    machines = machines.map((m) => tick(m, now, dt));
    lastTick = now;
  }
  reevaluate(now);
}

export function listMachines(plant) {
  advance();
  return {
    serverTime: Date.now(),
    machines: machines.filter((m) => !plant || m.def.plant === plant).map(snapshot),
  };
}

export function setRatedKw(id, ratedKw) {
  advance();
  const i = machines.findIndex((x) => x.def.id === id);
  if (i < 0) return null;
  save(RATING_KEY, { ...load(RATING_KEY, {}), [id]: ratedKw });
  const m = machines[i];
  machines[i] = {
    ...m,
    def: { ...m.def, ratedKw },
    loadFactor: m.on ? (m.kw / ratedKw) * 100 : 0,
  };
  return snapshot(machines[i]);
}

export function setMachineDetails(id, { name, type }) {
  advance();
  const i = machines.findIndex((x) => x.def.id === id);
  if (i < 0) return null;
  const patch = {
    ...(name === undefined ? {} : { name }),
    ...(type === undefined ? {} : { type }),
  };
  save(DETAILS_KEY, {
    ...load(DETAILS_KEY, {}),
    [id]: { ...load(DETAILS_KEY, {})[id], ...patch },
  });
  machines[i] = { ...machines[i], def: { ...machines[i].def, ...patch } };
  return snapshot(machines[i]);
}

export function machineTrend(id, hours) {
  advance();
  const m = machines.find((x) => x.def.id === id);
  if (!m) return null;
  const cutoff = Date.now() - hours * 3600000;
  return m.trend.filter((p) => p.t >= cutoff);
}

export function machineSummary(id, hours) {
  advance();
  const m = machines.find((x) => x.def.id === id);
  if (!m) return null;
  const scale = hours / 24;
  const today = m.hourlyKwh.reduce((a, b) => a + b, 0);
  const runSeconds = Math.round(m.todaySec * scale);
  return {
    hours,
    kwh: today * scale,
    runKwh: today * scale,
    runSeconds,
    avgLoadFactor: m.def.ratedKw ? (m.def.baseKw / m.def.ratedKw) * 100 : 0,
    avgPf: m.pfRunN ? m.pfRunSum / m.pfRunN : null,
  };
}

export function listAlerts(plant) {
  advance();
  return sortAlerts([...alertMap.values()].filter((a) => !plant || a.plant === plant));
}
