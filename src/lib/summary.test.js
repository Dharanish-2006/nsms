import { describe, expect, it } from "vitest";
import { allMachinesSummary, periodSummary } from "./summary";

const m = (o) => ({
  type: "motor",
  ratedKw: 7.5,
  todaySec: 3600,
  todayIdleSec: 600,
  todayAvgKva: 10,
  periods: { today: { energyKwh: 10 } },
  avgPfRun: 0.9,
  ...o,
});

describe("allMachinesSummary", () => {
  it("adds energy, averages the rest per machine, weights power factor by energy", () => {
    const s = allMachinesSummary([
      m({}),
      m({
        todaySec: 7200,
        todayIdleSec: 1200,
        todayAvgKva: 20,
        periods: { today: { energyKwh: 30 } },
        avgPfRun: 0.8,
      }),
    ]);
    expect(s.kwh).toBe(40);
    expect(s.avgRunSec).toBe(5400);
    expect(s.avgIdleSec).toBe(900);
    expect(s.avgKva).toBe(15);
    expect(s.avgPf).toBeCloseTo((0.9 * 10 + 0.8 * 30) / 40);
  });
  it("lets the colour sorter count towards run time only", () => {
    const s = allMachinesSummary([
      m({}),
      m({
        type: "sortex",
        ratedKw: 0,
        todaySec: 1800,
        periods: { today: { energyKwh: 99 } },
      }),
    ]);
    expect(s.kwh).toBe(10);
    expect(s.avgRunSec).toBe(2700);
    expect(s.avgIdleSec).toBe(600);
    expect(s.avgKva).toBe(10);
  });
  it("gives null where there is no data", () => {
    const s = allMachinesSummary([m({ ratedKw: 0, avgPfRun: null, todayAvgKva: null })]);
    expect(s.avgPf).toBeNull();
    expect(s.avgKva).toBeNull();
    expect(s.avgIdleSec).toBeNull();
  });
});

describe("periodSummary", () => {
  it("averages run time over all machines and leaves the sorter out of motor figures", () => {
    const s = periodSummary([
      {
        type: "huller",
        kwh: 10,
        avgPf: 0.8,
        avgKva: 4,
        ratedKw: 5,
        idleSec: 600,
        runSec: 3600,
      },
      {
        type: "sortex",
        kwh: 0,
        avgPf: null,
        avgKva: 0,
        ratedKw: 0,
        idleSec: 0,
        runSec: 1800,
      },
    ]);
    expect(s.kwh).toBe(10);
    expect(s.avgRunSec).toBe(2700);
    expect(s.avgPf).toBeCloseTo(0.8);
    expect(s.avgKva).toBe(4);
    expect(s.avgIdleSec).toBe(600);
  });
});
