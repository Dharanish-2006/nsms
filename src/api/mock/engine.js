import { ApiError } from "../client";
import { sortAlerts } from "../../lib/alerts";
import { PARAMS } from "../../lib/params";
import { istHour } from "../../lib/format";
import { kwToHp, mechanicalOutput } from "../../lib/motor";
import { evaluate } from "./alertEngine";
import { createInitial, MACHINES, PLANTS, tick } from "./sim";
import { load, save } from "./storage";

const TH_KEY = "rmm.mock.thresholds";
const DETAILS_KEY = "rmm.mock.details";
const RATING_KEY = "rmm.mock.ratings";

const DEFAULT_THRESHOLDS = [
  { id: "t1", param: "overVoltage", machineId: "all", limit: 250 },
  { id: "t2", param: "underVoltage", machineId: "all", limit: 200 },
  { id: "t3", param: "overCurrent", machineId: "all", limit: 10 },
  { id: "t4", param: "motorOverload", machineId: "all", limit: 90 },
  { id: "t5", param: "noPaddyRunning", machineId: "all", limit: 30 },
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

function mockPeriodStats(m, scale, stdFactor = 1) {
  const isMotor = m.def.type !== "sortex";
  const todayKwh = m.hourlyKwh.reduce((a, b) => a + b, 0);
  const runSec = Math.round(m.todaySec * scale);
  const energyKwh = Number((todayKwh * scale * stdFactor).toFixed(2));
  if (!isMotor) return { runSec, energyKwh };
  const hours = runSec / 3600;
  // Standard at the average load: rated kW x load / efficiency (90 % lowest, 80 % highest).
  const avgKw = hours > 0 ? energyKwh / hours : 0;
  const load = m.def.ratedKw ? Math.min(1.5, (avgKw * 0.85) / m.def.ratedKw) : 0;
  const expectedMinKwh = m.def.ratedKw
    ? Number(((m.def.ratedKw * load * hours) / 0.9).toFixed(2))
    : null;
  const expectedMaxKwh = m.def.ratedKw
    ? Number(((m.def.ratedKw * load * hours) / 0.8).toFixed(2))
    : null;
  let standard = "NO_RUN";
  if (runSec > 0 && runSec < 600) standard = "INSUFFICIENT";
  else if (runSec > 0 && expectedMinKwh != null) {
    standard =
      energyKwh < expectedMinKwh
        ? "BELOW_RANGE"
        : energyKwh > expectedMaxKwh
          ? "ABOVE_RANGE"
          : "WITHIN_RANGE";
  }
  return {
    runSec,
    energyKwh,
    avgPf: m.pfRunN ? Number((m.pfRunSum / m.pfRunN).toFixed(3)) : m.def.basePf,
    expectedMinKwh,
    expectedMaxKwh,
    standard,
  };
}

function snapshot(m) {
  const isMotor = m.def.type !== "sortex";
  const maxDemandKva = isMotor
    ? Number(((m.def.baseKw * 1.12) / Math.max(m.def.basePf, 0.7)).toFixed(2))
    : null;
  return {
    id: m.def.id,
    name: m.def.name,
    plant: m.def.plant,
    type: m.def.type,
    ratedKw: isMotor ? m.def.ratedKw : 0,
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
    todayIdleSec: isMotor ? Math.round(m.todaySec * 0.08) : 0,
    todayAvgKva: isMotor
      ? Number((m.def.baseKw / Math.max(m.def.basePf, 0.7)).toFixed(2))
      : null,
    runStart: m.runStart,
    lastStop: m.lastStop,
    runSec: m.runSec,
    todaySec: m.todaySec,
    totalRuntimeSec: m.totalRuntimeSec,
    avgPfRun: m.pfRunN ? m.pfRunSum / m.pfRunN : null,
    hourlyKwh: m.hourlyKwh,
    hourOn: m.hourOn,
    maxDemandKva,
    maxDemandKvaSource: isMotor ? "SOFTWARE" : null,
    periods: {
      today: mockPeriodStats(m, 1, 1),
      yesterday: mockPeriodStats(m, 1.05, 0.98),
      last7: mockPeriodStats(m, 6.4, 1.01),
      month: mockPeriodStats(m, 14.5, 1.0),
    },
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

const RANGE_SCALES = { today: 1, yesterday: 1.05, last7: 6.4, month: 14.5 };

export function reportsAnalytics(plant, range = "today", machineId = null) {
  advance();
  const scale = RANGE_SCALES[range] ?? 1;
  const now = Date.now();
  const list = machines.filter((m) => !plant || m.def.plant === plant);
  const rawTotalKwh = list.reduce(
    (sum, m) => sum + m.hourlyKwh.reduce((a, b) => a + b, 0) * scale,
    0,
  );

  const machineRows = list.map((m, idx) => {
    const isMotor = m.def.type !== "sortex";
    const ratedKw = isMotor ? m.def.ratedKw : 0;
    const ratedHp = ratedKw ? kwToHp(ratedKw) : null;
    const period = mockPeriodStats(m, scale, 1);
    const runSec = period.runSec;
    // Realistic varied profiles across demo machines
    const idleShare = !isMotor ? 0 : idx === 1 ? 0.28 : idx === 0 ? 0.08 : 0.14;
    const idleSec = isMotor ? Math.round(runSec * idleShare) : 0;
    const loadedSec = Math.max(0, runSec - idleSec);
    const idleKwh = isMotor ? Number(((ratedKw * 0.18 * idleSec) / 3600).toFixed(2)) : 0;
    const avgRunKw = runSec > 0 ? period.energyKwh / (runSec / 3600) : m.def.baseKw;
    const mech = ratedHp ? mechanicalOutput(avgRunKw, ratedHp) : null;
    const avgLoadPct = isMotor
      ? Number(
          (mech ? mech.loadPct : ratedKw ? (avgRunKw / ratedKw) * 100 : 0).toFixed(1),
        )
      : 0;
    const peakLoadPct = isMotor ? Number(Math.min(115, avgLoadPct * 1.18).toFixed(1)) : 0;
    const avgKva = Number((avgRunKw / Math.max(m.def.basePf, 0.7)).toFixed(2));
    const maxKva = Number((avgKva * 1.14).toFixed(2));
    const peakDemandKva = isMotor ? Number((avgKva * 1.1).toFixed(2)) : null;

    const pfProblemCount = !isMotor
      ? 0
      : m.def.basePf < 0.85
        ? Math.round(2 * scale)
        : idx === 0
          ? Math.round(1 * Math.min(scale, 3))
          : 0;
    const problemCounts = {
      powerFactor: pfProblemCount,
      overVoltage: 0,
      underVoltage: 0,
      overCurrent: isMotor && idx === 0 ? Math.max(0, Math.round(scale / 3)) : 0,
      motorOverload: isMotor && idx === 1 ? Math.max(0, Math.round(scale / 4)) : 0,
      noPaddyRunning: isMotor && idx === 1 ? Math.max(0, Math.round(scale / 3)) : 0,
    };
    const problemCount = Object.values(problemCounts).reduce(
      (sum, count) => sum + count,
      0,
    );

    const underloadSec = isMotor ? Math.round(runSec * (idx === 1 ? 0.34 : 0.14)) : 0;
    const overloadSec = isMotor ? Math.round(runSec * (idx === 0 ? 0.12 : 0.06)) : 0;
    const optimalSec = isMotor
      ? Math.max(0, runSec - idleSec - underloadSec - overloadSec)
      : 0;

    return {
      machineId: m.def.id,
      machineName: m.def.name,
      type: m.def.type,
      ratedKw,
      ratedHp,
      runSec,
      switchOns: runSec > 0 ? Math.max(1, Math.round(runSec / 14400)) : 0,
      switchOffs: runSec > 0 ? Math.max(1, Math.round(runSec / 14400)) : 0,
      loadedSec,
      idleSec,
      idlePct: runSec > 0 && isMotor ? Number(((idleSec / runSec) * 100).toFixed(1)) : 0,
      idleKwh,
      kwh: period.energyKwh,
      runKwh: period.energyKwh,
      energySharePct:
        rawTotalKwh > 0 ? Number(((period.energyKwh / rawTotalKwh) * 100).toFixed(1)) : 0,
      expectedMinKwh: period.expectedMinKwh ?? null,
      expectedMaxKwh: period.expectedMaxKwh ?? null,
      standard: period.standard ?? null,
      avgPf: isMotor ? (period.avgPf ?? null) : null,
      avgKw: Number(avgRunKw.toFixed(2)),
      maxKw: Number((avgRunKw * 1.16).toFixed(2)),
      avgLoadPct,
      peakLoadPct,
      avgKva,
      maxKva,
      peakDemandKva,
      demandKvaSource: isMotor ? "SOFTWARE" : null,
      problemCount,
      problemCounts,
      lastProblemAt: problemCount > 0 ? now - 45 * 60000 : null,
      loadBands: {
        available: isMotor && ratedKw > 0 && runSec > 0,
        idleSec,
        underloadSec,
        optimalSec,
        overloadSec,
      },
    };
  });

  const hourlyMode = range === "today" || range === "yesterday";
  const slotCount = hourlyMode
    ? range === "today"
      ? Math.max(6, istHour(now) - 5)
      : 24
    : range === "last7"
      ? 7
      : 15;
  const selectedRow =
    machineRows.find((r) => r.machineId === machineId) ??
    machineRows.find((r) => r.type !== "sortex") ??
    machineRows[0] ??
    null;
  const selectedSim = selectedRow
    ? list.find((m) => m.def.id === selectedRow.machineId)
    : null;

  const series = Array.from({ length: slotCount }, (_, i) => {
    const t = hourlyMode
      ? now - (slotCount - 1 - i) * 3600000
      : now - (slotCount - 1 - i) * 86400000;
    const label = hourlyMode
      ? `${String((6 + i) % 24).padStart(2, "0")}:00`
      : new Date(t).toLocaleDateString("en-GB", {
          timeZone: "Asia/Kolkata",
          day: "2-digit",
          month: "short",
        });
    const wave = 0.88 + 0.2 * Math.sin(i * 0.7);
    const baseKw = selectedRow ? selectedRow.avgKw * wave : 0;
    const baseKva = selectedRow ? selectedRow.avgKva * wave : 0;
    return {
      t,
      label,
      avgKva: Number(baseKva.toFixed(2)),
      peakKva: Number((baseKva * 1.12).toFixed(2)),
      demandKva: Number((baseKva * 1.07).toFixed(2)),
      avgKw: Number(baseKw.toFixed(2)),
    };
  });

  const problemTimeline = series.map((s, i) => ({
    t: s.t,
    label: s.label,
    problemCounts: {
      powerFactor: i % 3 === 1 ? 1 : 0,
      overVoltage: 0,
      underVoltage: 0,
      overCurrent: i % 5 === 2 ? 1 : 0,
      motorOverload: i % 7 === 3 ? 1 : 0,
      noPaddyRunning: i % 6 === 4 ? 1 : 0,
    },
  }));

  let selectedMachine = null;
  if (selectedRow && selectedSim) {
    const isMotor = selectedRow.type !== "sortex";
    const bands = selectedRow.loadBands;
    const bandTotal = Math.max(
      1,
      bands.idleSec + bands.underloadSec + bands.optimalSec + bands.overloadSec,
    );
    const optimalPct = Math.round((bands.optimalSec / bandTotal) * 100);
    const mech = selectedRow.ratedHp
      ? mechanicalOutput(selectedRow.avgKw, selectedRow.ratedHp)
      : null;
    let insight;
    if (!isMotor) {
      insight = {
        tone: "idle",
        headline: "Non-motor equipment",
        detail: "Motor load insight and kVA demand apply to motor-driven machines only.",
      };
    } else if (selectedRow.idlePct >= 25) {
      insight = {
        tone: "warn",
        headline: "High suspected idle runtime",
        detail: `${selectedRow.idlePct.toFixed(0)}% of runtime ran at or below 10% load (${selectedRow.idleKwh.toFixed(1)} kWh wasted).`,
      };
    } else if (selectedRow.avgLoadPct < 50) {
      insight = {
        tone: "warn",
        headline: "Underloaded operation",
        detail: `Averaged ${selectedRow.avgLoadPct.toFixed(0)}% of ${selectedRow.ratedHp} HP.`,
      };
    } else {
      insight = {
        tone: "ok",
        headline: "Healthy operating load",
        detail: `${optimalPct}% of runtime stayed in the 70–90% optimal load band.`,
      };
    }

    selectedMachine = {
      machineId: selectedRow.machineId,
      machineName: selectedRow.machineName,
      type: selectedRow.type,
      ratedKw: selectedRow.ratedKw,
      ratedHp: selectedRow.ratedHp,
      avgEfficiency: mech?.efficiency ?? 0.9,
      avgOutputHp: mech ? Number(mech.outputHp.toFixed(1)) : 0,
      avgLoadPct: selectedRow.avgLoadPct,
      peakLoadPct: selectedRow.peakLoadPct,
      loadBands: bands,
      insight,
      kvaDemand: {
        peakDemandKva: selectedRow.peakDemandKva,
        source: selectedRow.demandKvaSource,
        avgKva: selectedRow.avgKva,
        maxKva: selectedRow.maxKva,
        avgKw: selectedRow.avgKw,
        series,
      },
    };
  }

  return {
    range,
    plant: plant || machineRows[0]?.plant || "Plant 1",
    startMs: now - (hourlyMode ? slotCount * 3600000 : slotCount * 86400000),
    endMs: now,
    totals: {
      totalKwh: Number(rawTotalKwh.toFixed(2)),
      totalRunSec: machineRows.reduce((s, r) => s + r.runSec, 0),
      totalIdleSec: machineRows.reduce((s, r) => s + r.idleSec, 0),
      totalIdleKwh: Number(machineRows.reduce((s, r) => s + r.idleKwh, 0).toFixed(2)),
      totalProblems: machineRows.reduce((s, r) => s + r.problemCount, 0),
    },
    machines: machineRows,
    problemTimeline,
    selectedMachine,
  };
}

// One production day as a run timeline per machine, like the real /reports/timeline.
export function reportsTimeline(plant, date = null) {
  advance();
  const H = 3600000;
  const now = Date.now();
  const dayKey = (ms) => new Date(ms + 5.5 * H - 6 * H).toISOString().slice(0, 10);
  const day = date || dayKey(now);
  const startMs = Date.parse(`${day}T06:00:00+05:30`);
  const endMs = startMs + 24 * H;
  const age = Math.floor((now - startMs) / (24 * H));
  const exact = age <= 7;
  const list = machines.filter((m) => !plant || m.def.plant === plant);
  const rows = list.map((m, idx) => {
    // each machine starts a little after the one before it, like the real process line
    const blocks = [
      [1 + idx * 0.4, 4.2 + idx * 0.1],
      [5.6 + idx * 0.2, 8.4],
      [9.3, 11.6],
    ];
    const stretches = [];
    blocks.forEach(([from, to], i) => {
      const st = startMs + from * H;
      let en = startMs + to * H;
      let ongoing = false;
      if (st >= now) return;
      if (en > now) {
        en = now;
        ongoing = m.on;
        if (!m.on) en = Math.max(st, now - 10 * 60000);
      }
      if (en > st)
        stretches.push({
          startMs: Math.round(st),
          endMs: Math.round(en),
          ongoing: ongoing && i >= 0,
        });
    });
    const hourRunSec = Array.from({ length: 24 }, (_, h) => {
      const hs = startMs + h * H;
      return Math.round(
        stretches.reduce(
          (sum, s) =>
            sum + Math.max(0, Math.min(s.endMs, hs + H) - Math.max(s.startMs, hs)) / 1000,
          0,
        ),
      );
    });
    return {
      machineId: m.def.id,
      machineName: m.def.name,
      hourRunSec,
      stretches: exact ? stretches : [],
    };
  });
  return {
    date: day,
    startMs,
    endMs,
    nowMs: now,
    exact,
    hours: Array.from(
      { length: 24 },
      (_, i) => `${String((6 + i) % 24).padStart(2, "0")}:00`,
    ),
    plant: plant || list[0]?.def.plant || "Plant 1",
    machines: rows,
  };
}
