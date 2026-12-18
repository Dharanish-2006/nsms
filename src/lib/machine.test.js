import { describe, expect, it } from "vitest";
import { utilisationPct } from "./machine";

describe("utilisationPct", () => {
  it("is the share of energy used while running", () => {
    expect(utilisationPct(80, 100)).toBe(80);
  });
  it("is empty when nothing was consumed", () => {
    expect(utilisationPct(0, 0)).toBeNull();
  });
  it("stays within 0 to 100", () => {
    expect(utilisationPct(120, 100)).toBe(100);
    expect(utilisationPct(-5, 100)).toBe(0);
  });
});

describe("smart-milling helpers", async () => {
  const { hasEnergyMetrics, periodOf, plantPeriod, rangeText, verdictOf } =
    await import("./machine");
  const { fmtRuntime } = await import("./format");
  it("formats running time as hrs and mins", () => {
    expect(fmtRuntime(59)).toBe("0 hrs 0 mins");
    expect(fmtRuntime(7200 + 180)).toBe("2 hrs 3 mins");
    expect(fmtRuntime(51 * 3600 + 5 * 60)).toBe("2 days 3 hrs 5 mins");
    expect(fmtRuntime(86400)).toBe("1 day 0 hrs 0 mins");
    expect(fmtRuntime(86400 + 3600 + 60)).toBe("1 day 1 hr 1 min");
  });
  it("hides energy metrics for sorters", () => {
    expect(hasEnergyMetrics({ type: "sortex" })).toBe(false);
    expect(hasEnergyMetrics({ type: "sheller" })).toBe(true);
  });
  it("reads a period defensively", () => {
    expect(periodOf({}, "today")).toBeNull();
    expect(rangeText(null)).toBe("N/A");
    expect(verdictOf("BELOW_RANGE").label).toBe("Below range");
  });
  it("sums the plant standard range and judges it", () => {
    const row = (e, lo, hi, s, standard = "WITHIN_RANGE") => ({
      type: "sheller",
      periods: {
        today: {
          runSec: s,
          energyKwh: e,
          expectedMinKwh: lo,
          expectedMaxKwh: hi,
          standard,
        },
      },
    });
    const p = plantPeriod(
      [row(50, 44.76, 55.95, 21600), row(10, 10, 20, 3600), { type: "sortex" }],
      "today",
    );
    expect(p.expectedMinKwh).toBeCloseTo(54.76);
    expect(p.standard).toBe("WITHIN_RANGE");
    expect(plantPeriod([{ type: "sheller" }], "today")).toBeNull();
    // a machine that has only just started is left out of the comparison
    const short = plantPeriod(
      [row(50, 44.76, 55.95, 21600), row(0.01, 0.02, 0.03, 15, "INSUFFICIENT")],
      "today",
    );
    expect(short.expectedMaxKwh).toBeCloseTo(55.95);
    const none = plantPeriod([row(0.01, 0.02, 0.03, 15, "INSUFFICIENT")], "today");
    expect(none.standard).toBe("INSUFFICIENT");
  });
});

describe("motor output", async () => {
  const { efficiencyForHp, mechanicalOutput } = await import("./motor");
  it("uses the guide's efficiency by motor size", () => {
    expect(efficiencyForHp(3)).toBe(0.8);
    expect(efficiencyForHp(7.5)).toBe(0.85);
    expect(efficiencyForHp(25)).toBe(0.9);
    expect(efficiencyForHp(0.5)).toBeNull();
    expect(efficiencyForHp(60)).toBeNull();
  });
  it("converts active power to mechanical output and load", () => {
    const r = mechanicalOutput(14.9, 25); // 14.9 x 0.90 / 0.7457
    expect(r.outputHp).toBeCloseTo(17.983, 2);
    expect(r.loadPct).toBeCloseTo(71.9, 1);
    expect(mechanicalOutput(0, 25).outputHp).toBe(0);
    expect(mechanicalOutput(5, 60)).toBeNull();
  });
});
