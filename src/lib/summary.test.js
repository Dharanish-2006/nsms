import { describe, expect, it } from "vitest";
import { allMachinesSummary } from "./summary";

const m = (o) => ({
  type: "motor",
  todaySec: 3600,
  periods: { today: { energyKwh: 10 } },
  avgPfRun: 0.9,
  maxDemandKva: 12,
  name: "A",
  ...o,
});

describe("allMachinesSummary", () => {
  it("adds energy and runtime, weights power factor by energy, picks the highest peak", () => {
    const s = allMachinesSummary(
      [
        m({}),
        m({
          name: "B",
          todaySec: 7200,
          periods: { today: { energyKwh: 30 } },
          avgPfRun: 0.8,
          maxDemandKva: 20,
        }),
      ],
      [],
      0,
    );
    expect(s.kwh).toBe(40);
    expect(s.runSec).toBe(10800);
    expect(s.avgRunSec).toBe(5400);
    expect(s.avgPf).toBeCloseTo((0.9 * 10 + 0.8 * 30) / 40);
    expect(s.peak).toEqual({ kva: 20, name: "B" });
  });
  it("keeps the colour sorter out of energy, power factor and peak", () => {
    const s = allMachinesSummary(
      [m({ type: "sortex", todaySec: 1800, periods: { today: { energyKwh: 99 } } })],
      [],
      0,
    );
    expect(s.runSec).toBe(1800);
    expect(s.kwh).toBe(0);
    expect(s.avgPf).toBeNull();
    expect(s.peak).toBeNull();
  });
  it("counts active alerts and those raised since the day started", () => {
    const s = allMachinesSummary(
      [],
      [
        { status: "active", since: 50 },
        { status: "recovered", since: 150 },
        { status: "active", since: 200 },
      ],
      100,
    );
    expect(s.activeAlerts).toBe(2);
    expect(s.alertsToday).toBe(2);
  });
});
