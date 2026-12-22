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
  const { hasEnergyMetrics, periodOf } = await import("./machine");
  const { fmtRuntime } = await import("./format");
  it("formats running time as hrs and mins", () => {
    expect(fmtRuntime(59)).toBe("0 hrs 0 mins");
    expect(fmtRuntime(7200 + 180)).toBe("2 hrs 3 mins");
    expect(fmtRuntime(51 * 3600 + 5 * 60)).toBe("51 hrs 5 mins");
    expect(fmtRuntime(86400)).toBe("24 hrs 0 mins");
    expect(fmtRuntime(86400 + 3600 + 60)).toBe("25 hrs 1 min");
  });
  it("hides energy metrics for sorters", () => {
    expect(hasEnergyMetrics({ type: "sortex" })).toBe(false);
    expect(hasEnergyMetrics({ type: "sheller" })).toBe(true);
  });
  it("reads a period defensively", () => {
    expect(periodOf({}, "today")).toBeNull();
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
